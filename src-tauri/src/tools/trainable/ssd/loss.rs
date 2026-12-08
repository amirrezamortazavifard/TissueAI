use burn::nn::loss::HuberLossConfig;
use burn::tensor::{backend::Backend, Tensor};

use super::boxes::{
    box_regression, generate_all_default_boxes, get_overlapping_dflt_boxes,
    target_lbls_to_default_boxes,
};

use burn::prelude::Int;

pub struct SSDLossInput<B: Backend> {
    pub class_logits: Tensor<B, 3>,
    pub bbox_logits: Tensor<B, 3>,
    pub layer_outputs: [Tensor<B, 4>; 6],
    pub gt_boxes: Tensor<B, 2>,
    pub target_labels: Tensor<B, 1, Int>,
}

fn cross_entropy_loss<B: Backend>(
    logits: Tensor<B, 2>,
    targets: Tensor<B, 1, Int>,
) -> Tensor<B, 1> {
    let box_count = targets.dims()[0];
    let log_probabilities = burn::tensor::activation::log_softmax(logits, 1);
    let targets = targets.reshape([box_count, 1]);
    let nll = log_probabilities.gather(1, targets) * -1.0;
    nll.reshape([box_count])
}

pub fn calculate_loss<B: Backend>(input: SSDLossInput<B>) -> Tensor<B, 1> {
    let device = &input.class_logits.device();
    let dflt_bxs = generate_all_default_boxes(&input.layer_outputs);
    let num_default_boxes = dflt_bxs.dims()[0];

    let gt_boxes = input.gt_boxes;
    let target_labels = input.target_labels;
    let bbox_logits = input.bbox_logits.squeeze::<2>();
    let class_logits = input.class_logits.squeeze::<2>();

    if gt_boxes.dims()[0] == 0 {
        let zeros = Tensor::<B, 1, Int>::zeros([num_default_boxes], device);
        return cross_entropy_loss(class_logits, zeros).mean().reshape([1]);
    }

    let matching_dflt_boxes = get_overlapping_dflt_boxes(gt_boxes.clone(), dflt_bxs.clone(), 0.5);
    let cls_boxes = target_lbls_to_default_boxes(&matching_dflt_boxes, target_labels, num_default_boxes);
    let conf_loss = cross_entropy_loss(class_logits, cls_boxes.clone());

    let fg_label_mask = cls_boxes.greater_elem(0);
    let fg_nonzero = fg_label_mask.nonzero();
    if fg_nonzero.is_empty() {
        return conf_loss.mean().reshape([1]);
    }

    let fg_index_map = Tensor::cat(fg_nonzero, 0);
    let fg_data: Vec<i32> = fg_index_map
        .clone()
        .into_data()
        .to_vec::<i32>()
        .unwrap_or_default();
    if fg_data.is_empty() {
        return conf_loss.mean().reshape([1]);
    }

    // Extract matched positive anchors using safe non-negative matching indices
    let matching_int = matching_dflt_boxes.clone().greater_elem(-1).nonzero();
    if matching_int.is_empty() {
        return conf_loss.mean().reshape([1]);
    }
    let pos_dflt_idx = Tensor::cat(matching_int, 0);
    let gt_match_idx = matching_dflt_boxes.select(0, pos_dflt_idx.clone());

    let gt_bx_matches = gt_boxes.select(0, gt_match_idx);
    let dflt_bx_matches = dflt_bxs.select(0, pos_dflt_idx.clone());
    let box_trans = box_regression(gt_bx_matches, dflt_bx_matches, (10.0, 10.0, 5.0, 5.0));
    let pred_boxes_trans: Tensor<B, 2> = bbox_logits.select(0, pos_dflt_idx);

    let huber_loss = HuberLossConfig::new(1.0).init();
    // Reduction::Mean divides by (N_pos * 4); multiply by 4.0 so localization aligns per-box with L_conf / N_pos
    let pred_box_loss =
        huber_loss.forward(pred_boxes_trans, box_trans, burn::nn::loss::Reduction::Mean) * 4.0;

    let available_neg = num_default_boxes.saturating_sub(fg_data.len());
    let n = (fg_data.len() as f32).max(1.0);
    let lconf_fg = conf_loss.clone().select(0, fg_index_map).sum();
    let lconf = if available_neg > 0 {
        let hard_neg_cnt = (fg_data.len() * 3).min(available_neg).max(1);
        let conf_loss_data: Vec<f32> = conf_loss
            .clone()
            .into_data()
            .to_vec::<f32>()
            .unwrap_or_default();
        let mut hrd_neg_loss_data = conf_loss_data;
        for &idx in &fg_data {
            if idx >= 0 && (idx as usize) < hrd_neg_loss_data.len() {
                hrd_neg_loss_data[idx as usize] = f32::NEG_INFINITY;
            }
        }
        let hrd_neg_loss = Tensor::<B, 1>::from_floats(hrd_neg_loss_data.as_slice(), device);
        let (_vals, bg_index_map) = hrd_neg_loss.sort_descending_with_indices(0);
        let bg_index_map = bg_index_map.slice(0..hard_neg_cnt);
        lconf_fg + conf_loss.select(0, bg_index_map).sum()
    } else {
        lconf_fg
    };

    (lconf / n) + pred_box_loss.reshape([1])
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::tools::trainable::ssd::model::SSD;
    use burn::backend::NdArray;

    #[test]
    fn test_ssd_loss_background_only_no_panic_no_nan() {
        let h = std::thread::Builder::new()
            .stack_size(16 * 1024 * 1024)
            .spawn(|| {
                type B = NdArray<f32>;
                let device = Default::default();
                let model = SSD::<B>::new(&device, 2);
                let input = Tensor::<B, 4>::zeros([1, 3, 300, 300], &device);
                let (class_logits, bbox_logits, layer_outputs) = model.forward(input);
                let gt_boxes = Tensor::<B, 2>::from_floats([[0.0, 0.0, 0.01, 0.01]], &device);
                let target_labels = Tensor::<B, 1, Int>::from_data([0i32], &device);
                let loss = calculate_loss(SSDLossInput {
                    class_logits,
                    bbox_logits,
                    layer_outputs,
                    gt_boxes,
                    target_labels,
                });
                let val = loss.into_scalar();
                assert!(val.is_finite(), "SSD loss must be finite, got {}", val);
            })
            .unwrap();
        h.join().unwrap();
    }

    #[test]
    fn test_ssd_loss_with_foreground_box_finite() {
        let h = std::thread::Builder::new()
            .stack_size(16 * 1024 * 1024)
            .spawn(|| {
                type B = NdArray<f32>;
                let device = Default::default();
                let model = SSD::<B>::new(&device, 3);
                let input = Tensor::<B, 4>::zeros([1, 3, 300, 300], &device);
                let (class_logits, bbox_logits, layer_outputs) = model.forward(input);
                let gt_boxes = Tensor::<B, 2>::from_floats([[0.2, 0.2, 0.6, 0.6]], &device);
                let target_labels = Tensor::<B, 1, Int>::from_data([1i32], &device);
                let loss = calculate_loss(SSDLossInput {
                    class_logits,
                    bbox_logits,
                    layer_outputs,
                    gt_boxes,
                    target_labels,
                });
                let val = loss.into_scalar();
                assert!(val.is_finite() && val > 0.0, "Expected finite positive SSD loss, got {}", val);
            })
            .unwrap();
        h.join().unwrap();
    }
}
