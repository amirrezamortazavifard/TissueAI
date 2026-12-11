use std::sync::atomic::{AtomicBool, Ordering};

use image::{imageops::FilterType, DynamicImage, RgbImage};
use serde::{Deserialize, Serialize};

use crate::tools::detection::bounding_box::BoundingBox;

/// Exemplar bounding box in original image pixel coordinates `[x1, y1, x2, y2]`.
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ExemplarBoxInput {
    pub x1: f32,
    pub y1: f32,
    pub x2: f32,
    pub y2: f32,
    #[serde(default)]
    pub negative: bool,
    #[serde(default)]
    pub label: Option<String>,
}

/// Configuration for the built-in exemplar cell/object matcher.
#[derive(Debug, Clone)]
pub struct ExemplarSearchConfig {
    #[allow(dead_code)]
    pub confidence_threshold: f32,
    #[allow(dead_code)]
    pub nms_threshold: f32,
    pub raw_conf_floor: f32,
    pub rotation_invariant: bool,
    pub scale_invariant: bool,
    pub class_name: String,
}

impl Default for ExemplarSearchConfig {
    fn default() -> Self {
        Self {
            confidence_threshold: 0.55,
            nms_threshold: 0.45,
            raw_conf_floor: 0.20,
            rotation_invariant: true,
            scale_invariant: true,
            class_name: "Exemplar Cell".to_string(),
        }
    }
}

struct TemplateVariant {
    w: usize,
    h: usize,
    /// Elliptical center weights summing to 1.0
    weights: Vec<f32>,
    /// Zero-mean normalized luma values (pre-weighted by sqrt(weight))
    luma_norm: Vec<f32>,
    /// Zero-mean normalized gradient values (pre-weighted by sqrt(weight))
    grad_norm: Vec<f32>,
    /// Mean Lab color of the weighted core
    mean_lab: [f32; 3],
    /// Luma standard deviation of the weighted core
    luma_std: f32,
}

#[inline]
fn srgb_to_linear(c: u8) -> f32 {
    let v = c as f32 / 255.0;
    if v <= 0.04045 {
        v / 12.92
    } else {
        ((v + 0.055) / 1.055).powf(2.4)
    }
}

#[inline]
fn lab_f(t: f32) -> f32 {
    if t > 0.008856 {
        t.cbrt()
    } else {
        7.787 * t + 16.0 / 116.0
    }
}

#[inline]
fn rgb_to_lab(r: u8, g: u8, b: u8) -> [f32; 3] {
    let rl = srgb_to_linear(r);
    let gl = srgb_to_linear(g);
    let bl = srgb_to_linear(b);

    let x = (rl * 0.4124564 + gl * 0.3575761 + bl * 0.1804375) / 0.95047;
    let y = rl * 0.2126729 + gl * 0.7151522 + bl * 0.0721750;
    let z = (rl * 0.0193339 + gl * 0.1191920 + bl * 0.9503041) / 1.08883;

    let fx = lab_f(x);
    let fy = lab_f(y);
    let fz = lab_f(z);
    [116.0 * fy - 16.0, 500.0 * (fx - fy), 200.0 * (fy - fz)]
}

struct ImagePlanes {
    w: usize,
    h: usize,
    luma: Vec<f32>,
    grad: Vec<f32>,
    lab: Vec<[f32; 3]>,
    // Integral images (size (w+1)*(h+1)) for O(1) window mean/std pre-filtering
    int_luma: Vec<f64>,
    int_luma_sq: Vec<f64>,
    int_l: Vec<f64>,
    int_a: Vec<f64>,
    int_b: Vec<f64>,
}

impl ImagePlanes {
    fn from_rgb(img: &RgbImage) -> Self {
        let w = img.width() as usize;
        let h = img.height() as usize;
        let raw = img.as_raw();
        let n = w * h;

        let mut luma = vec![0f32; n];
        let mut lab = vec![[0f32; 3]; n];
        for i in 0..n {
            let p = i * 3;
            let r = raw[p];
            let g = raw[p + 1];
            let b = raw[p + 2];
            luma[i] = 0.299 * r as f32 + 0.587 * g as f32 + 0.114 * b as f32;
            lab[i] = rgb_to_lab(r, g, b);
        }

        // Sobel gradient magnitude
        let mut grad = vec![0f32; n];
        if w >= 3 && h >= 3 {
            for y in 1..(h - 1) {
                for x in 1..(w - 1) {
                    let idx = |yy: usize, xx: usize| luma[yy * w + xx];
                    let gx = -idx(y - 1, x - 1) + idx(y - 1, x + 1)
                        - 2.0 * idx(y, x - 1)
                        + 2.0 * idx(y, x + 1)
                        - idx(y + 1, x - 1)
                        + idx(y + 1, x + 1);
                    let gy = -idx(y - 1, x - 1) - 2.0 * idx(y - 1, x) - idx(y - 1, x + 1)
                        + idx(y + 1, x - 1)
                        + 2.0 * idx(y + 1, x)
                        + idx(y + 1, x + 1);
                    grad[y * w + x] = (gx * gx + gy * gy).sqrt();
                }
            }
        }

        let iw = w + 1;
        let ih = h + 1;
        let mut int_luma = vec![0.0f64; iw * ih];
        let mut int_luma_sq = vec![0.0f64; iw * ih];
        let mut int_l = vec![0.0f64; iw * ih];
        let mut int_a = vec![0.0f64; iw * ih];
        let mut int_b = vec![0.0f64; iw * ih];

        for y in 0..h {
            let mut row_lu = 0.0f64;
            let mut row_lu2 = 0.0f64;
            let mut row_l = 0.0f64;
            let mut row_a = 0.0f64;
            let mut row_b = 0.0f64;
            for x in 0..w {
                let i = y * w + x;
                let lu = luma[i] as f64;
                row_lu += lu;
                row_lu2 += lu * lu;
                row_l += lab[i][0] as f64;
                row_a += lab[i][1] as f64;
                row_b += lab[i][2] as f64;

                let dst = (y + 1) * iw + (x + 1);
                let above = y * iw + (x + 1);
                int_luma[dst] = int_luma[above] + row_lu;
                int_luma_sq[dst] = int_luma_sq[above] + row_lu2;
                int_l[dst] = int_l[above] + row_l;
                int_a[dst] = int_a[above] + row_a;
                int_b[dst] = int_b[above] + row_b;
            }
        }

        Self {
            w,
            h,
            luma,
            grad,
            lab,
            int_luma,
            int_luma_sq,
            int_l,
            int_a,
            int_b,
        }
    }

    #[inline]
    fn rect_sum(sat: &[f64], iw: usize, x0: usize, y0: usize, x1: usize, y1: usize) -> f64 {
        sat[y1 * iw + x1] - sat[y0 * iw + x1] - sat[y1 * iw + x0] + sat[y0 * iw + x0]
    }

    #[inline]
    fn window_stats(&self, x0: usize, y0: usize, tw: usize, th: usize) -> ([f32; 3], f32) {
        let iw = self.w + 1;
        let x1 = x0 + tw;
        let y1 = y0 + th;
        let area = (tw * th).max(1) as f64;

        let s_lu = Self::rect_sum(&self.int_luma, iw, x0, y0, x1, y1);
        let s_lu2 = Self::rect_sum(&self.int_luma_sq, iw, x0, y0, x1, y1);
        let mean_lu = s_lu / area;
        let var_lu = (s_lu2 / area - mean_lu * mean_lu).max(0.0);

        let ml = (Self::rect_sum(&self.int_l, iw, x0, y0, x1, y1) / area) as f32;
        let ma = (Self::rect_sum(&self.int_a, iw, x0, y0, x1, y1) / area) as f32;
        let mb = (Self::rect_sum(&self.int_b, iw, x0, y0, x1, y1) / area) as f32;
        ([ml, ma, mb], var_lu.sqrt() as f32)
    }
}

fn build_elliptical_weights(w: usize, h: usize) -> Vec<f32> {
    let mut weights = vec![0f32; w * h];
    let cx = (w as f32 - 1.0) * 0.5;
    let cy = (h as f32 - 1.0) * 0.5;
    let rx = (w as f32 * 0.5).max(1.0);
    let ry = (h as f32 * 0.5).max(1.0);
    let mut sum = 0.0f32;
    for y in 0..h {
        let dy = (y as f32 - cy) / ry;
        for x in 0..w {
            let dx = (x as f32 - cx) / rx;
            let r2 = dx * dx + dy * dy;
            // Smooth Gaussian falloff focused on the cell interior, down-weighting corner background
            let wt = (-1.65 * r2).exp();
            weights[y * w + x] = wt;
            sum += wt;
        }
    }
    if sum > 0.0 {
        for wt in &mut weights {
            *wt /= sum;
        }
    }
    weights
}

fn normalize_patch(vals: &[f32], weights: &[f32]) -> (Vec<f32>, f32) {
    let mut mean = 0.0f32;
    for (v, w) in vals.iter().zip(weights.iter()) {
        mean += v * w;
    }
    let mut var = 0.0f32;
    let mut out = vec![0f32; vals.len()];
    for i in 0..vals.len() {
        let d = vals[i] - mean;
        var += weights[i] * d * d;
        out[i] = d * weights[i].sqrt();
    }
    let std = var.sqrt().max(1e-5);
    let norm = var.sqrt().max(1e-5);
    for v in &mut out {
        *v /= norm;
    }
    (out, std)
}

fn build_template_variant(
    luma_patch: &[f32],
    grad_patch: &[f32],
    mean_lab: [f32; 3],
    w: usize,
    h: usize,
) -> TemplateVariant {
    let weights = build_elliptical_weights(w, h);
    let (luma_norm, luma_std) = normalize_patch(luma_patch, &weights);
    let (grad_norm, _) = normalize_patch(grad_patch, &weights);
    TemplateVariant {
        w,
        h,
        weights,
        luma_norm,
        grad_norm,
        mean_lab,
        luma_std,
    }
}

fn rotate_patch_90(src: &[f32], w: usize, h: usize) -> (Vec<f32>, usize, usize) {
    let mut dst = vec![0f32; w * h];
    for y in 0..h {
        for x in 0..w {
            let nx = h - 1 - y;
            let ny = x;
            dst[ny * h + nx] = src[y * w + x];
        }
    }
    (dst, h, w)
}

fn extract_scaled_patch(
    planes: &ImagePlanes,
    x0: usize,
    y0: usize,
    bw: usize,
    bh: usize,
    tw: usize,
    th: usize,
) -> (Vec<f32>, Vec<f32>, [f32; 3]) {
    let mut luma = vec![0f32; tw * th];
    let mut grad = vec![0f32; tw * th];
    let mut sum_lab = [0.0f32; 3];
    let mut w_sum = 0.0f32;

    for ty in 0..th {
        let sy = (y0 as f32 + (ty as f32 + 0.5) * bh as f32 / th as f32)
            .clamp(0.0, (planes.h - 1) as f32) as usize;
        for tx in 0..tw {
            let sx = (x0 as f32 + (tx as f32 + 0.5) * bw as f32 / tw as f32)
                .clamp(0.0, (planes.w - 1) as f32) as usize;
            let si = sy * planes.w + sx;
            let ti = ty * tw + tx;
            luma[ti] = planes.luma[si];
            grad[ti] = planes.grad[si];
            let dx = (tx as f32 / tw.max(1) as f32) - 0.5;
            let dy = (ty as f32 / th.max(1) as f32) - 0.5;
            if dx * dx + dy * dy <= 0.25 {
                sum_lab[0] += planes.lab[si][0];
                sum_lab[1] += planes.lab[si][1];
                sum_lab[2] += planes.lab[si][2];
                w_sum += 1.0;
            }
        }
    }
    if w_sum > 0.0 {
        sum_lab[0] /= w_sum;
        sum_lab[1] /= w_sum;
        sum_lab[2] /= w_sum;
    }
    (luma, grad, sum_lab)
}

fn build_exemplar_variants(
    planes: &ImagePlanes,
    box_px: [usize; 4],
    rotation_invariant: bool,
    scale_invariant: bool,
) -> Vec<TemplateVariant> {
    let [x0, y0, x1, y1] = box_px;
    let bw = (x1 - x0).max(4);
    let bh = (y1 - y0).max(4);

    let scales: &[f32] = if scale_invariant {
        &[0.85, 1.0, 1.18]
    } else {
        &[1.0]
    };

    let mut variants = Vec::new();
    for &sc in scales {
        let tw = ((bw as f32 * sc).round() as usize).clamp(6, planes.w.saturating_sub(2).max(6));
        let th = ((bh as f32 * sc).round() as usize).clamp(6, planes.h.saturating_sub(2).max(6));
        let (lu, gr, mean_lab) = extract_scaled_patch(planes, x0, y0, bw, bh, tw, th);
        variants.push(build_template_variant(&lu, &gr, mean_lab, tw, th));

        if rotation_invariant {
            let (lu90, w90, h90) = rotate_patch_90(&lu, tw, th);
            let (gr90, _, _) = rotate_patch_90(&gr, tw, th);
            variants.push(build_template_variant(&lu90, &gr90, mean_lab, w90, h90));

            let (lu180, w180, h180) = rotate_patch_90(&lu90, w90, h90);
            let (gr180, _, _) = rotate_patch_90(&gr90, w90, h90);
            variants.push(build_template_variant(&lu180, &gr180, mean_lab, w180, h180));

            let (lu270, w270, h270) = rotate_patch_90(&lu180, w180, h180);
            let (gr270, _, _) = rotate_patch_90(&gr180, w180, h180);
            variants.push(build_template_variant(&lu270, &gr270, mean_lab, w270, h270));
        }
    }
    variants
}

/// Evaluates weighted ZNCC + gradient correlation + CIE L*a*b* similarity at window `(x0, y0)`.
fn score_window(planes: &ImagePlanes, x0: usize, y0: usize, tpl: &TemplateVariant) -> f32 {
    let tw = tpl.w;
    let th = tpl.h;
    if x0 + tw > planes.w || y0 + th > planes.h {
        return 0.0;
    }

    // Fast O(1) integral-image cascade pre-filter
    let (win_lab, win_std) = planes.window_stats(x0, y0, tw, th);
    if win_std < tpl.luma_std * 0.22 {
        return 0.0;
    }
    let dl = win_lab[0] - tpl.mean_lab[0];
    let da = win_lab[1] - tpl.mean_lab[1];
    let db = win_lab[2] - tpl.mean_lab[2];
    let delta_e_sq = dl * dl + da * da + db * db;
    if delta_e_sq > 1600.0 {
        return 0.0;
    }

    // Weighted window stats for luma and gradient
    let mut sum_lu = 0.0f32;
    let mut sum_gr = 0.0f32;
    for ty in 0..th {
        let row = (y0 + ty) * planes.w + x0;
        let trow = ty * tw;
        for tx in 0..tw {
            let wt = tpl.weights[trow + tx];
            let pi = row + tx;
            sum_lu += planes.luma[pi] * wt;
            sum_gr += planes.grad[pi] * wt;
        }
    }

    let mut dot_lu = 0.0f32;
    let mut var_lu = 0.0f32;
    let mut dot_gr = 0.0f32;
    let mut var_gr = 0.0f32;
    for ty in 0..th {
        let row = (y0 + ty) * planes.w + x0;
        let trow = ty * tw;
        for tx in 0..tw {
            let ti = trow + tx;
            let wt = tpl.weights[ti];
            let sqrt_w = wt.sqrt();
            let d_lu = planes.luma[row + tx] - sum_lu;
            let d_gr = planes.grad[row + tx] - sum_gr;
            var_lu += wt * d_lu * d_lu;
            var_gr += wt * d_gr * d_gr;
            dot_lu += d_lu * sqrt_w * tpl.luma_norm[ti];
            dot_gr += d_gr * sqrt_w * tpl.grad_norm[ti];
        }
    }

    let ncc_lu = (dot_lu / var_lu.sqrt().max(1e-5)).clamp(-1.0, 1.0);
    if ncc_lu < 0.10 {
        return 0.0;
    }
    let ncc_gr = (dot_gr / var_gr.sqrt().max(1e-5)).clamp(-1.0, 1.0);
    let color_sim = (-delta_e_sq / (2.0 * 24.0 * 24.0)).exp();

    // Combined multi-cue similarity in [0, 1]
    let combined = 0.56 * ncc_lu.max(0.0) + 0.24 * ncc_gr.max(0.0) + 0.20 * color_sim;
    combined.clamp(0.0, 1.0)
}

/// Runs pure-Rust exemplar-based cell/object detection across the entire image.
/// Returns all raw candidate boxes above `config.raw_conf_floor` in original image coordinates
/// (center `x, y, width, height`) so live confidence & NMS re-filtering works seamlessly.
#[allow(dead_code)]
pub fn detect_by_exemplars(
    img: &DynamicImage,
    positive_boxes: &[ExemplarBoxInput],
    negative_boxes: &[ExemplarBoxInput],
    config: &ExemplarSearchConfig,
) -> Result<(Vec<BoundingBox>, u32, u32), String> {
    detect_by_exemplars_with_progress(
        img,
        positive_boxes,
        negative_boxes,
        config,
        None,
        |_, _, _| {},
    )
}

pub fn detect_by_exemplars_with_progress<F>(
    img: &DynamicImage,
    positive_boxes: &[ExemplarBoxInput],
    negative_boxes: &[ExemplarBoxInput],
    config: &ExemplarSearchConfig,
    cancel_flag: Option<&AtomicBool>,
    mut on_progress: F,
) -> Result<(Vec<BoundingBox>, u32, u32), String>
where
    F: FnMut(usize, usize, &str),
{
    if positive_boxes.is_empty() {
        return Err("Draw at least one example bounding box around a target cell/object".to_string());
    }

    let orig_w = img.width();
    let orig_h = img.height();
    if orig_w < 8 || orig_h < 8 {
        return Err("Image is too small for exemplar detection".to_string());
    }

    // Adaptive working scale: keep tiny exemplars >= 10px while capping large images <= 1800px
    let first_b = &positive_boxes[0];
    let ex_min_side = ((first_b.x2 - first_b.x1).abs().min((first_b.y2 - first_b.y1).abs())).max(8.0);
    let max_dim = orig_w.max(orig_h) as f32;
    let target_max_dim = if ex_min_side < 24.0 { 1600.0 } else { 1280.0 };
    let mut work_scale = (target_max_dim / max_dim).min(1.0);
    if ex_min_side * work_scale > 34.0 {
        work_scale = (30.0 / ex_min_side).min(work_scale);
    } else if ex_min_side * work_scale < 10.0 {
        let min_for_detail = (10.0 / ex_min_side).min(1800.0 / max_dim).min(1.0);
        work_scale = work_scale.max(min_for_detail);
    }
    work_scale = work_scale.clamp(0.15, 1.0);

    let work_w = ((orig_w as f32 * work_scale).round() as u32).max(16);
    let work_h = ((orig_h as f32 * work_scale).round() as u32).max(16);
    let rgb_work = if work_w == orig_w && work_h == orig_h {
        img.to_rgb8()
    } else {
        img.resize_exact(work_w, work_h, FilterType::Triangle).to_rgb8()
    };

    let planes = ImagePlanes::from_rgb(&rgb_work);

    let to_work_box = |b: &ExemplarBoxInput| -> [usize; 4] {
        let x0 = ((b.x1.min(b.x2) * work_scale).floor() as isize).clamp(0, planes.w as isize - 5) as usize;
        let y0 = ((b.y1.min(b.y2) * work_scale).floor() as isize).clamp(0, planes.h as isize - 5) as usize;
        let x1 = ((b.x1.max(b.x2) * work_scale).ceil() as isize).clamp(x0 as isize + 4, planes.w as isize) as usize;
        let y1 = ((b.y1.max(b.y2) * work_scale).ceil() as isize).clamp(y0 as isize + 4, planes.h as isize) as usize;
        [x0, y0, x1, y1]
    };

    let mut pos_variants = Vec::new();
    for b in positive_boxes {
        let wb = to_work_box(b);
        pos_variants.extend(build_exemplar_variants(
            &planes,
            wb,
            config.rotation_invariant,
            config.scale_invariant,
        ));
    }

    let mut neg_variants = Vec::new();
    for b in negative_boxes {
        let wb = to_work_box(b);
        neg_variants.extend(build_exemplar_variants(
            &planes,
            wb,
            config.rotation_invariant,
            false,
        ));
    }

    // Stride adapts to template size so search stays responsive
    let ref_tpl = &pos_variants[0];
    let stride = ((ref_tpl.w.min(ref_tpl.h)) / 10).clamp(1, 3);
    let total_variants = pos_variants.len().max(1);

    let mut raw_boxes: Vec<BoundingBox> = Vec::new();
    for (v_idx, tpl) in pos_variants.iter().enumerate() {
        if cancel_flag.map_or(false, |c| c.load(Ordering::Relaxed)) {
            return Err("Detection cancelled by user".to_string());
        }

        let max_y = planes.h.saturating_sub(tpl.h);
        let max_x = planes.w.saturating_sub(tpl.w);
        let mut y = 0usize;
        let mut row_tick = 0usize;
        while y <= max_y {
            row_tick += 1;
            if row_tick % 16 == 0 && cancel_flag.map_or(false, |c| c.load(Ordering::Relaxed)) {
                return Err("Detection cancelled by user".to_string());
            }
            let mut x = 0usize;
            while x <= max_x {
                let mut s = score_window(&planes, x, y, tpl);
                if s >= config.raw_conf_floor {
                    if !neg_variants.is_empty() {
                        let neg_max = neg_variants
                            .iter()
                            .map(|nt| score_window(&planes, x, y, nt))
                            .fold(0.0f32, f32::max);
                        if neg_max >= 0.62 && neg_max >= s * 0.90 {
                            s *= 0.25;
                        }
                    }
                    if s >= config.raw_conf_floor {
                        let cx = (x as f32 + tpl.w as f32 * 0.5) / work_scale;
                        let cy = (y as f32 + tpl.h as f32 * 0.5) / work_scale;
                        let bw = tpl.w as f32 / work_scale;
                        let bh = tpl.h as f32 / work_scale;
                        raw_boxes.push(BoundingBox {
                            x: cx,
                            y: cy,
                            width: bw,
                            height: bh,
                            confidence: s,
                            class_id: 0,
                            class_name: config.class_name.clone(),
                        });
                    }
                }
                x += stride;
            }
            y += stride;
        }

        on_progress(
            v_idx + 1,
            total_variants,
            &format!("Scanned template {}/{}", v_idx + 1, total_variants),
        );
    }

    // Guarantee user's drawn exemplar boxes are represented with high confidence
    for b in positive_boxes {
        let x1 = b.x1.min(b.x2).clamp(0.0, orig_w as f32);
        let y1 = b.y1.min(b.y2).clamp(0.0, orig_h as f32);
        let x2 = b.x1.max(b.x2).clamp(0.0, orig_w as f32);
        let y2 = b.y1.max(b.y2).clamp(0.0, orig_h as f32);
        let w = (x2 - x1).max(2.0);
        let h = (y2 - y1).max(2.0);
        raw_boxes.push(BoundingBox {
            x: x1 + w * 0.5,
            y: y1 + h * 0.5,
            width: w,
            height: h,
            confidence: 0.99,
            class_id: 0,
            class_name: b
                .label
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| config.class_name.clone()),
        });
    }

    Ok((raw_boxes, orig_w, orig_h))
}

#[cfg(test)]
mod tests {
    use super::*;
    use image::Rgb;

    #[test]
    fn test_exemplar_detects_repeated_cells() {
        let mut img = RgbImage::from_pixel(160, 120, Rgb([235, 235, 240]));
        let centers = [(30i32, 30i32), (90, 35), (50, 85), (125, 85)];
        for &(cx, cy) in &centers {
            for dy in -8..=8 {
                for dx in -8..=8 {
                    if dx * dx + dy * dy <= 64 {
                        img.put_pixel((cx + dx) as u32, (cy + dy) as u32, Rgb([95, 45, 130]));
                    }
                }
            }
        }
        let dyn_img = DynamicImage::ImageRgb8(img);
        let pos = vec![ExemplarBoxInput {
            x1: 20.0,
            y1: 20.0,
            x2: 40.0,
            y2: 40.0,
            negative: false,
            label: None,
        }];
        let cfg = ExemplarSearchConfig::default();
        let (raw, _, _) = detect_by_exemplars(&dyn_img, &pos, &[], &cfg).unwrap();
        let filtered = crate::tools::detection::yolo_model::YoloModel::filter_and_nms(
            &raw,
            0.55,
            0.40,
        );
        assert!(
            filtered.len() >= 4,
            "Expected at least 4 detected cells, got {}",
            filtered.len()
        );
    }
}
