use image::{DynamicImage, RgbImage};
use serde::{Deserialize, Serialize};

fn default_false() -> bool {
    false
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct FeatureSettings {
    pub gaussian_enabled: bool,
    pub gaussian_sigmas: Vec<f32>,
    pub sobel_enabled: bool,
    pub sobel_sigmas: Vec<f32>,
    pub laplacian_enabled: bool,
    pub laplacian_sigmas: Vec<f32>,
    #[serde(default = "default_false")]
    pub stain_od_enabled: bool,
    #[serde(default = "default_false")]
    pub structure_tensor_enabled: bool,
}

impl Default for FeatureSettings {
    fn default() -> Self {
        Self {
            gaussian_enabled: true,
            gaussian_sigmas: vec![1.0, 2.0],
            sobel_enabled: true,
            sobel_sigmas: vec![1.0, 2.0],
            laplacian_enabled: true,
            laplacian_sigmas: vec![2.0, 4.0],
            stain_od_enabled: true,
            structure_tensor_enabled: false,
        }
    }
}

impl FeatureSettings {
    pub fn total_feature_count(&self) -> usize {
        let mut count = 3; // HSV
        if self.gaussian_enabled {
            count += self.gaussian_sigmas.len();
        }
        if self.sobel_enabled {
            count += self.sobel_sigmas.len();
        }
        if self.laplacian_enabled {
            count += self.laplacian_sigmas.len();
        }
        if self.stain_od_enabled {
            // Hematoxylin OD, Eosin OD, Optical Density Magnitude
            count += 3;
        }
        if self.structure_tensor_enabled {
            // Local intensity std dev + Chroma saturation gradient proxy
            count += 2;
        }
        count
    }
}

fn to_grayscale_norm(img: &RgbImage) -> Vec<f32> {
    let (w, h) = img.dimensions();
    let mut gray = vec![0.0f32; (w * h) as usize];
    for y in 0..h {
        for x in 0..w {
            let p = img.get_pixel(x, y);
            let r = p[0] as f32 / 255.0;
            let g = p[1] as f32 / 255.0;
            let b = p[2] as f32 / 255.0;
            gray[(y * w + x) as usize] = 0.299 * r + 0.587 * g + 0.114 * b;
        }
    }
    gray
}

fn to_hsv(img: &RgbImage) -> (Vec<f32>, Vec<f32>, Vec<f32>) {
    let (w, h) = img.dimensions();
    let n = (w * h) as usize;
    let mut h_channel = vec![0.0f32; n];
    let mut s_channel = vec![0.0f32; n];
    let mut v_channel = vec![0.0f32; n];

    for y in 0..h {
        for x in 0..w {
            let p = img.get_pixel(x, y);
            let r = p[0] as f32 / 255.0;
            let g = p[1] as f32 / 255.0;
            let b = p[2] as f32 / 255.0;
            let max = r.max(g).max(b);
            let min = r.min(g).min(b);
            let d = max - min;
            let idx = (y * w + x) as usize;

            v_channel[idx] = max;
            s_channel[idx] = if max == 0.0 { 0.0 } else { d / max };

            if d == 0.0 {
                h_channel[idx] = 0.0;
            } else if max == r {
                h_channel[idx] = 60.0 * (((g - b) / d) % 6.0);
            } else if max == g {
                h_channel[idx] = 60.0 * (((b - r) / d) + 2.0);
            } else {
                h_channel[idx] = 60.0 * (((r - g) / d) + 4.0);
            }
            if h_channel[idx] < 0.0 {
                h_channel[idx] += 360.0;
            }
            h_channel[idx] /= 360.0;
        }
    }
    (h_channel, s_channel, v_channel)
}

/// Ruifrok & Johnston H&E Optical Density stain projection for histology images.
fn to_he_optical_density(img: &RgbImage) -> (Vec<f32>, Vec<f32>, Vec<f32>) {
    // Inverse color-deconvolution weights for standard H&E brightfield stains
    let (w, h) = img.dimensions();
    let n = (w * h) as usize;
    let mut hema = vec![0.0f32; n];
    let mut eosin = vec![0.0f32; n];
    let mut total_od = vec![0.0f32; n];

    for y in 0..h {
        for x in 0..w {
            let p = img.get_pixel(x, y);
            let idx = (y * w + x) as usize;
            let od_r = -((p[0].max(1) as f32) / 255.0).ln();
            let od_g = -((p[1].max(1) as f32) / 255.0).ln();
            let od_b = -((p[2].max(1) as f32) / 255.0).ln();

            let h_val = (1.88 * od_r - 0.07 * od_g - 0.60 * od_b).clamp(0.0, 4.0);
            let e_val = (-1.02 * od_r + 1.13 * od_g - 0.48 * od_b).clamp(0.0, 4.0);
            hema[idx] = h_val;
            eosin[idx] = e_val;
            total_od[idx] = (od_r + od_g + od_b) / 3.0;
        }
    }
    (hema, eosin, total_od)
}

fn make_gaussian_kernel(sigma: f32) -> Vec<f32> {
    let safe_sigma = sigma.max(0.2);
    let radius = ((safe_sigma * 3.0) as i32).max(1) as usize;
    let size = radius * 2 + 1;
    let mut kernel = vec![0.0f32; size];
    let mut sum = 0.0;
    for i in 0..size {
        let x = i as f32 - radius as f32;
        kernel[i] = (-x * x / (2.0 * safe_sigma * safe_sigma)).exp();
        sum += kernel[i];
    }
    let denom = sum.max(1e-6);
    for v in kernel.iter_mut() {
        *v /= denom;
    }
    kernel
}

fn convolve_horizontal(gray: &[f32], w: u32, h: u32, kernel: &[f32]) -> Vec<f32> {
    let radius = kernel.len() / 2;
    let mut out = vec![0.0f32; gray.len()];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let mut sum = 0.0;
            for k in 0..kernel.len() {
                let nx = x as i32 + k as i32 - radius as i32;
                let nx = nx.max(0).min(w as i32 - 1) as usize;
                sum += gray[y * w as usize + nx] * kernel[k];
            }
            out[y * w as usize + x] = sum;
        }
    }
    out
}

fn convolve_vertical(gray: &[f32], w: u32, h: u32, kernel: &[f32]) -> Vec<f32> {
    let radius = kernel.len() / 2;
    let mut out = vec![0.0f32; gray.len()];
    for y in 0..h as usize {
        for x in 0..w as usize {
            let mut sum = 0.0;
            for k in 0..kernel.len() {
                let ny = y as i32 + k as i32 - radius as i32;
                let ny = ny.max(0).min(h as i32 - 1) as usize;
                sum += gray[ny * w as usize + x] * kernel[k];
            }
            out[y * w as usize + x] = sum;
        }
    }
    out
}

fn gaussian_blur(gray: &[f32], w: u32, h: u32, sigma: f32) -> Vec<f32> {
    let kernel = make_gaussian_kernel(sigma);
    let temp = convolve_horizontal(gray, w, h, &kernel);
    convolve_vertical(&temp, w, h, &kernel)
}

fn sobel_magnitude(gray: &[f32], w: u32, h: u32, sigma: f32) -> Vec<f32> {
    let blurred = gaussian_blur(gray, w, h, sigma);
    let mut mag = vec![0.0f32; blurred.len()];
    if w < 3 || h < 3 {
        return mag;
    }

    for y in 1..(h as usize - 1) {
        for x in 1..(w as usize - 1) {
            let idx = y * w as usize + x;
            let gx = -blurred[(y - 1) * w as usize + (x - 1)]
                - 2.0 * blurred[y * w as usize + (x - 1)]
                - blurred[(y + 1) * w as usize + (x - 1)]
                + blurred[(y - 1) * w as usize + (x + 1)]
                + 2.0 * blurred[y * w as usize + (x + 1)]
                + blurred[(y + 1) * w as usize + (x + 1)];
            let gy = -blurred[(y - 1) * w as usize + (x - 1)]
                - 2.0 * blurred[(y - 1) * w as usize + x]
                - blurred[(y - 1) * w as usize + (x + 1)]
                + blurred[(y + 1) * w as usize + (x - 1)]
                + 2.0 * blurred[(y + 1) * w as usize + x]
                + blurred[(y + 1) * w as usize + (x + 1)];
            mag[idx] = (gx * gx + gy * gy).sqrt();
        }
    }
    mag
}

fn laplacian(gray: &[f32], w: u32, h: u32, sigma: f32) -> Vec<f32> {
    let blurred = gaussian_blur(gray, w, h, sigma);
    let mut out = vec![0.0f32; blurred.len()];
    if w < 3 || h < 3 {
        return out;
    }

    for y in 1..(h as usize - 1) {
        for x in 1..(w as usize - 1) {
            let idx = y * w as usize + x;
            out[idx] = -4.0 * blurred[idx]
                + blurred[(y - 1) * w as usize + x]
                + blurred[(y + 1) * w as usize + x]
                + blurred[y * w as usize + (x - 1)]
                + blurred[y * w as usize + (x + 1)];
        }
    }
    out
}

fn local_std_dev(gray: &[f32], w: u32, h: u32, sigma: f32) -> Vec<f32> {
    let mean = gaussian_blur(gray, w, h, sigma);
    let sq: Vec<f32> = gray.iter().map(|v| v * v).collect();
    let mean_sq = gaussian_blur(&sq, w, h, sigma);
    mean_sq
        .iter()
        .zip(mean.iter())
        .map(|(&ms, &m)| (ms - m * m).max(0.0).sqrt())
        .collect()
}

pub struct FeatureMaps {
    pub width: u32,
    pub height: u32,
    pub maps: Vec<Vec<f32>>,
    pub feature_count: usize,
}

pub fn extract_feature_maps(img: &DynamicImage, settings: &FeatureSettings) -> FeatureMaps {
    let rgb = img.to_rgb8();
    let (w, h) = rgb.dimensions();
    let gray = to_grayscale_norm(&rgb);
    let (h_ch, s_ch, v_ch) = to_hsv(&rgb);

    let mut maps: Vec<Vec<f32>> = Vec::new();
    maps.push(h_ch);
    maps.push(s_ch.clone());
    maps.push(v_ch);

    if settings.gaussian_enabled {
        for &sigma in &settings.gaussian_sigmas {
            maps.push(gaussian_blur(&gray, w, h, sigma));
        }
    }
    if settings.sobel_enabled {
        for &sigma in &settings.sobel_sigmas {
            maps.push(sobel_magnitude(&gray, w, h, sigma));
        }
    }
    if settings.laplacian_enabled {
        for &sigma in &settings.laplacian_sigmas {
            maps.push(laplacian(&gray, w, h, sigma));
        }
    }
    if settings.stain_od_enabled {
        let (hema, eosin, od) = to_he_optical_density(&rgb);
        maps.push(hema);
        maps.push(eosin);
        maps.push(od);
    }
    if settings.structure_tensor_enabled {
        maps.push(local_std_dev(&gray, w, h, 2.0));
        maps.push(local_std_dev(&s_ch, w, h, 2.0));
    }

    let feature_count = maps.len();
    FeatureMaps {
        width: w,
        height: h,
        maps,
        feature_count,
    }
}

pub fn get_feature_vector(feature_maps: &FeatureMaps, x: u32, y: u32) -> Vec<f32> {
    let idx = (y * feature_maps.width + x) as usize;
    feature_maps
        .maps
        .iter()
        .map(|m| {
            let v = m[idx];
            if v.is_finite() { v } else { 0.0 }
        })
        .collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_feature_scales_bounded_and_finite() {
        let img = DynamicImage::ImageRgb8(RgbImage::from_pixel(32, 32, image::Rgb([190, 95, 160])));
        let settings = FeatureSettings::default();
        let maps = extract_feature_maps(&img, &settings);
        assert_eq!(maps.feature_count, settings.total_feature_count());
        let fv = get_feature_vector(&maps, 16, 16);
        assert_eq!(fv.len(), maps.feature_count);
        for val in &fv {
            assert!(val.is_finite());
            assert!(val.abs() <= 5.0, "feature magnitude unexpectedly large: {}", val);
        }
    }
}
