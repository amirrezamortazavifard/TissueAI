use aes::Aes128;
use aes::Aes192;
use aes::Aes256;
use cipher::{BlockDecryptMut, BlockEncryptMut, KeyIvInit};
use sha2::{Digest, Sha256};
use std::path::{Path, PathBuf};

type Aes128CbcDec = cbc::Decryptor<Aes128>;
type Aes192CbcDec = cbc::Decryptor<Aes192>;
type Aes256CbcDec = cbc::Decryptor<Aes256>;

type Aes256CbcEnc = cbc::Encryptor<Aes256>;

/// Default internal salt for proprietary model key derivation.
const DEFAULT_MODEL_SALT: &[u8] = b"TissueAI::ProprietaryModel::Key::v1";

/// Entropy salt used by TissueAI C# Windows DPAPI SecureStorage.
const DPAPI_ENTROPY: [u8; 8] = [11, 23, 54, 87, 12, 9, 3, 15];

#[derive(serde::Deserialize, Debug)]
struct LicenseData {
    #[serde(alias = "Key", alias = "key")]
    key: Option<String>,
    #[serde(alias = "IV", alias = "iv")]
    iv: Option<String>,
}

#[cfg(target_os = "windows")]
fn decrypt_windows_dpapi(encrypted_data: &[u8], entropy: &[u8]) -> Option<Vec<u8>> {
    #[repr(C)]
    #[allow(non_snake_case)]
    struct DATA_BLOB {
        cbData: u32,
        pbData: *mut u8,
    }

    #[link(name = "crypt32")]
    extern "system" {
        fn CryptUnprotectData(
            pDataIn: *const DATA_BLOB,
            ppszDataDescr: *mut *mut u16,
            pOptionalEntropy: *const DATA_BLOB,
            pvReserved: *mut std::ffi::c_void,
            pPromptStruct: *mut std::ffi::c_void,
            dwFlags: u32,
            pDataOut: *mut DATA_BLOB,
        ) -> i32;
    }

    #[link(name = "kernel32")]
    extern "system" {
        fn LocalFree(hMem: *mut std::ffi::c_void) -> *mut std::ffi::c_void;
    }

    let in_blob = DATA_BLOB {
        cbData: encrypted_data.len() as u32,
        pbData: encrypted_data.as_ptr() as *mut u8,
    };

    let entropy_blob = DATA_BLOB {
        cbData: entropy.len() as u32,
        pbData: entropy.as_ptr() as *mut u8,
    };

    let mut out_blob = DATA_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    unsafe {
        let success = CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            &entropy_blob,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
            &mut out_blob,
        );

        if success != 0 && !out_blob.pbData.is_null() {
            let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
            let result = slice.to_vec();
            LocalFree(out_blob.pbData as *mut std::ffi::c_void);
            Some(result)
        } else {
            None
        }
    }
}

/// Try to load AES key and IV from TissueAI license.dat (DPAPI encrypted).
fn load_license_credentials(model_path: Option<&str>) -> Option<(Vec<u8>, [u8; 16])> {
    let mut candidate_paths: Vec<PathBuf> = Vec::new();

    // 1. User profile AppData\Roaming\TissueAI\license.dat
    if let Ok(appdata) = std::env::var("APPDATA") {
        candidate_paths.push(PathBuf::from(appdata).join("TissueAI").join("license.dat"));
    }
    if let Ok(home) = std::env::var("USERPROFILE") {
        candidate_paths.push(
            PathBuf::from(home)
                .join("AppData")
                .join("Roaming")
                .join("TissueAI")
                .join("license.dat"),
        );
    }

    // 2. Near model file or its parent directories
    if let Some(m_path) = model_path {
        let p = Path::new(m_path);
        let mut curr = p.parent();
        while let Some(parent) = curr {
            candidate_paths.push(parent.join("license.dat"));
            curr = parent.parent();
        }
    }

    // 3. Current working directory or exe directory
    candidate_paths.push(PathBuf::from("license.dat"));
    if let Ok(exe) = std::env::current_exe() {
        if let Some(parent) = exe.parent() {
            candidate_paths.push(parent.join("license.dat"));
        }
    }

    for path in candidate_paths {
        if path.is_file() {
            if let Ok(enc_bytes) = std::fs::read(&path) {
                let decrypted_bytes = {
                    #[cfg(target_os = "windows")]
                    {
                        decrypt_windows_dpapi(&enc_bytes, &DPAPI_ENTROPY)
                    }
                    #[cfg(not(target_os = "windows"))]
                    {
                        None
                    }
                };

                if let Some(plain_json_bytes) = decrypted_bytes {
                    if let Ok(lic) = serde_json::from_slice::<LicenseData>(&plain_json_bytes) {
                        if let (Some(k), Some(iv_str)) = (lic.key, lic.iv) {
                            let key_bytes = k.into_bytes();
                            let iv_bytes = iv_str.into_bytes();
                            if (key_bytes.len() == 16 || key_bytes.len() == 24 || key_bytes.len() == 32)
                                && iv_bytes.len() == 16
                            {
                                let mut iv = [0u8; 16];
                                iv.copy_from_slice(&iv_bytes);
                                return Some((key_bytes, iv));
                            }
                        }
                    }
                }
            }
        }
    }

    None
}

/// Resolve the AES key and 16-byte IV for proprietary models.
/// Key resolution order:
/// 1. Environment variable `TISSUEAI_MODEL_KEY`
/// 2. Key file next to model (`<model_path>.key` or directory `model_key.txt`)
/// 3. TissueAI software license file (`license.dat` protected by DPAPI)
/// 4. Secure deterministic derivation based on application signature
pub fn resolve_model_credentials(model_path: Option<&str>) -> (Vec<u8>, [u8; 16]) {
    // 1. Check environment variable
    if let Ok(env_key) = std::env::var("TISSUEAI_MODEL_KEY") {
        if !env_key.trim().is_empty() {
            let mut hasher = Sha256::new();
            hasher.update(env_key.trim().as_bytes());
            let key = hasher.finalize().to_vec();

            let mut iv_hasher = Sha256::new();
            iv_hasher.update(b"TissueAI_IV_SALT");
            iv_hasher.update(key.as_slice());
            let iv_hash = iv_hasher.finalize();
            let mut iv = [0u8; 16];
            iv.copy_from_slice(&iv_hash[..16]);
            return (key, iv);
        }
    }

    // 2. Check for key file next to model or in models directory
    if let Some(m_path) = model_path {
        let p = Path::new(m_path);
        let candidates = vec![
            p.with_extension("key"),
            p.parent().map(|dir| dir.join("model_key.txt")).unwrap_or_else(|| PathBuf::from("model_key.txt")),
            p.parent().map(|dir| dir.join(".model_key")).unwrap_or_else(|| PathBuf::from(".model_key")),
        ];

        for cand in candidates {
            if cand.exists() {
                if let Ok(content) = std::fs::read_to_string(&cand) {
                    let trimmed = content.trim();
                    if !trimmed.is_empty() {
                        let mut hasher = Sha256::new();
                        hasher.update(trimmed.as_bytes());
                        let key = hasher.finalize().to_vec();

                        let mut iv_hasher = Sha256::new();
                        iv_hasher.update(b"TissueAI_IV_SALT");
                        iv_hasher.update(key.as_slice());
                        let mut iv = [0u8; 16];
                        iv.copy_from_slice(&iv_hasher.finalize()[..16]);
                        return (key, iv);
                    }
                }
            }
        }
    }

    // 3. Check for official license.dat credentials (same as C# TissueAI)
    if let Some(creds) = load_license_credentials(model_path) {
        return creds;
    }

    // 4. Built-in default derivation for official proprietary models
    let mut key_hasher = Sha256::new();
    key_hasher.update(DEFAULT_MODEL_SALT);
    key_hasher.update(b"@TissueAI_Proprietary_Vision_Core_2026#");
    let key = key_hasher.finalize().to_vec();

    let mut iv_hasher = Sha256::new();
    iv_hasher.update(b"TissueAI_Default_IV_Vector_2026");
    iv_hasher.update(&key);
    let iv_hash = iv_hasher.finalize();
    let mut iv = [0u8; 16];
    iv.copy_from_slice(&iv_hash[..16]);

    (key, iv)
}

/// Decrypt AES-CBC encoded data using byte slices for key and IV.
pub fn decrypt_aes_cbc_bytes(data: &[u8], key: &[u8], iv: &[u8]) -> Result<Vec<u8>, String> {
    if iv.len() != 16 {
        return Err(format!("IV must be 16 bytes, got {}", iv.len()));
    }

    let mut buf = data.to_vec();
    let iv_arr: [u8; 16] = iv.try_into().map_err(|_| "Invalid IV slice".to_string())?;

    if buf.len() < 16 || buf.len() % 16 != 0 {
        return Err(format!(
            "Data too short or not block-aligned for AES-CBC (got {} bytes)",
            buf.len()
        ));
    }

    let buf_len = buf.len();

    match key.len() {
        16 => {
            let key_arr: [u8; 16] = key.try_into().unwrap();
            let decryptor = Aes128CbcDec::new(&key_arr.into(), &iv_arr.into());
            decryptor
                .decrypt_padded_mut::<block_padding::Pkcs7>(&mut buf[..buf_len])
                .map(|dec| dec.to_vec())
                .map_err(|e| format!("AES-128-CBC decrypt failed: {:?}", e))
        }
        24 => {
            let key_arr: [u8; 24] = key.try_into().unwrap();
            let decryptor = Aes192CbcDec::new(&key_arr.into(), &iv_arr.into());
            decryptor
                .decrypt_padded_mut::<block_padding::Pkcs7>(&mut buf[..buf_len])
                .map(|dec| dec.to_vec())
                .map_err(|e| format!("AES-192-CBC decrypt failed: {:?}", e))
        }
        32 => {
            let key_arr: [u8; 32] = key.try_into().unwrap();
            let decryptor = Aes256CbcDec::new(&key_arr.into(), &iv_arr.into());
            decryptor
                .decrypt_padded_mut::<block_padding::Pkcs7>(&mut buf[..buf_len])
                .map(|dec| dec.to_vec())
                .map_err(|e| format!("AES-256-CBC decrypt failed: {:?}", e))
        }
        len => Err(format!(
            "Invalid AES key length: {} bytes (must be 16, 24, or 32)",
            len
        )),
    }
}

/// Encrypt data with AES-256-CBC and PKCS#7 padding.
pub fn encrypt_aes_256_cbc(data: &[u8], key: &[u8], iv: &[u8]) -> Result<Vec<u8>, String> {
    if key.len() != 32 {
        return Err(format!("AES-256 requires 32-byte key, got {}", key.len()));
    }
    if iv.len() != 16 {
        return Err(format!("IV must be 16 bytes, got {}", iv.len()));
    }

    let key_arr: [u8; 32] = key.try_into().unwrap();
    let iv_arr: [u8; 16] = iv.try_into().unwrap();

    let encryptor = Aes256CbcEnc::new(&key_arr.into(), &iv_arr.into());
    let mut buf = vec![0u8; data.len() + 16];
    buf[..data.len()].copy_from_slice(data);

    match encryptor.encrypt_padded_mut::<block_padding::Pkcs7>(&mut buf, data.len()) {
        Ok(enc) => Ok(enc.to_vec()),
        Err(e) => Err(format!("AES-256-CBC encryption failed: {:?}", e)),
    }
}

/// Legacy string-based AES-CBC decryptor for backward compatibility.
pub fn decrypt_aes_cbc(data: &[u8], key: &str, iv: &str) -> Result<Vec<u8>, String> {
    decrypt_aes_cbc_bytes(data, key.as_bytes(), iv.as_bytes())
}

/// Load a model file into memory, automatically handling raw or encrypted models.
///
/// Detection order:
/// 1. Raw ONNX protobuf (starts with 0x08 0x09) → loaded directly.
/// 2. ONNX protobuf field tag 0x0A (string field, common in real ONNX models) → loaded directly.
/// 3. Encrypted proprietary model → decrypted in RAM with resolved key.
/// 4. If decryption fails (e.g. model was saved without encryption), fallback to raw bytes.
///    This handles ONNX models that don't start with the standard magic bytes.
pub fn try_decrypt_or_raw(model_path: &str) -> Result<Vec<u8>, String> {
    let data = std::fs::read(model_path)
        .map_err(|e| format!("Failed to read model file: {}", e))?;

    if data.is_empty() {
        return Err("Model file is empty".to_string());
    }

    // Check if raw ONNX protobuf — common magic bytes
    // ONNX ModelProto field 1 (ir_version, varint) → 0x08
    // ONNX ModelProto field 1 followed by value → 0x08 0x09 or 0x08 0x0A etc.
    // ONNX ModelProto field 2 (opset_import, embedded message) → 0x12
    // ONNX ModelProto field 7 (graph, embedded message) → 0x3A
    // Any protobuf varint field tag in first byte indicates raw proto
    let first = data[0];
    let is_likely_raw_protobuf = matches!(first, 0x08 | 0x0A | 0x12 | 0x1A | 0x22 | 0x2A | 0x32 | 0x3A | 0x42 | 0x4A | 0x52);

    if is_likely_raw_protobuf {
        return Ok(data);
    }

    // Attempt decryption with resolved credentials
    let (key, iv) = resolve_model_credentials(Some(model_path));
    match decrypt_aes_cbc_bytes(&data, &key, &iv) {
        Ok(decrypted) => Ok(decrypted),
        Err(decrypt_err) => {
            // Decryption failed — the file might be a valid ONNX model saved
            // without encryption (e.g. copied manually). Try loading it as-is.
            // If ORT rejects it later, the user will get a clearer error from ORT.
            eprintln!(
                "[TissueAI] Warning: decryption failed for '{}': {}. \
                 Attempting to load as raw model bytes.",
                model_path, decrypt_err
            );
            Ok(data)
        }
    }
}

/// Utility function to encrypt a raw model file to an encrypted proprietary model file.
pub fn encrypt_model_file(
    input_path: &str,
    output_path: &str,
    custom_passphrase: Option<&str>,
) -> Result<(), String> {
    let raw_data = std::fs::read(input_path)
        .map_err(|e| format!("Failed to read input model: {}", e))?;

    let (key, iv) = match custom_passphrase {
        Some(pass) if !pass.trim().is_empty() => {
            let mut hasher = Sha256::new();
            hasher.update(pass.trim().as_bytes());
            let k = hasher.finalize().to_vec();

            let mut iv_hasher = Sha256::new();
            iv_hasher.update(b"TissueAI_IV_SALT");
            iv_hasher.update(&k);
            let mut iv_arr = [0u8; 16];
            iv_arr.copy_from_slice(&iv_hasher.finalize()[..16]);
            (k, iv_arr)
        }
        _ => resolve_model_credentials(Some(output_path)),
    };

    let encrypted_data = encrypt_aes_256_cbc(&raw_data, &key, &iv)?;
    std::fs::write(output_path, encrypted_data)
        .map_err(|e| format!("Failed to write encrypted model: {}", e))?;

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_license_credential_loading_and_model_decrypt() {
        let model_path = format!(
            "{}\\AppData\\Roaming\\TissueAI\\models\\detect\\brain_cerebellum_purkinje_v1.tissueaimodel",
            std::env::var("USERPROFILE").unwrap_or_default()
        );
        if std::path::Path::new(&model_path).exists() {
            let loaded = try_decrypt_or_raw(&model_path).expect("Failed to decrypt real model");
            assert!(loaded.len() > 100);
            assert_eq!(loaded[0], 0x08);
            assert_eq!(loaded[1], 0x09);
        }
    }

    #[test]
    fn test_encryption_decryption_roundtrip() {
        let sample_weights = b"fake_proprietary_model_weights_data_block_padding_test";
        let (key, iv) = resolve_model_credentials(None);

        let encrypted = encrypt_aes_256_cbc(sample_weights, &key, &iv).expect("Encryption failed");
        assert_ne!(encrypted, sample_weights);

        let decrypted = decrypt_aes_cbc_bytes(&encrypted, &key, &iv).expect("Decryption failed");
        assert_eq!(decrypted, sample_weights);
    }

    #[test]
    fn test_raw_onnx_detection() {
        let fake_onnx = vec![0x08, 0x09, 0x01, 0x02, 0x03];
        let temp_dir = tempfile::tempdir().unwrap();
        let model_path = temp_dir.path().join("model.onnx");
        std::fs::write(&model_path, &fake_onnx).unwrap();

        let loaded = try_decrypt_or_raw(model_path.to_str().unwrap()).unwrap();
        assert_eq!(loaded, fake_onnx);
    }

    #[test]
    fn test_encrypted_model_detection_and_decrypt() {
        let proprietary_weights = b"PROPRIETARY_YOLO_ONNX_MODEL_CONTENT_2026";
        let temp_dir = tempfile::tempdir().unwrap();
        let enc_path = temp_dir.path().join("model.enc");

        let (key, iv) = resolve_model_credentials(None);
        let encrypted = encrypt_aes_256_cbc(proprietary_weights, &key, &iv).unwrap();
        std::fs::write(&enc_path, &encrypted).unwrap();

        let loaded = try_decrypt_or_raw(enc_path.to_str().unwrap()).unwrap();
        assert_eq!(loaded, proprietary_weights);
    }
}
