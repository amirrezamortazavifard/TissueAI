use rand::rngs::StdRng;
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use serde::{Deserialize, Serialize};

use super::classifier::TrainingSample;
use super::feature_extractor::FeatureSettings;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub enum RfNode {
    Leaf {
        probs: Vec<f32>,
    },
    Split {
        feature_idx: usize,
        threshold: f32,
        left: Box<RfNode>,
        right: Box<RfNode>,
    },
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct RandomForestModel {
    pub trees: Vec<RfNode>,
    pub feature_count: usize,
    pub num_classes: usize,
    pub max_depth: usize,
    #[serde(default)]
    pub feature_settings: Option<FeatureSettings>,
}

fn gini_impurity(counts: &[usize], total: usize) -> f32 {
    if total == 0 {
        return 0.0;
    }
    let t = total as f32;
    let sum_sq: f32 = counts.iter().map(|&c| (c as f32 / t).powi(2)).sum();
    1.0 - sum_sq
}

fn leaf_probs(counts: &[usize], num_classes: usize) -> Vec<f32> {
    let total: usize = counts.iter().sum();
    if total == 0 {
        return vec![1.0 / num_classes.max(1) as f32; num_classes];
    }
    let t = total as f32;
    counts.iter().map(|&c| c as f32 / t).collect()
}

fn build_tree<R: Rng>(
    samples: &[&TrainingSample],
    num_classes: usize,
    feature_count: usize,
    m_try: usize,
    depth: usize,
    max_depth: usize,
    min_samples_split: usize,
    rng: &mut R,
) -> RfNode {
    let mut counts = vec![0usize; num_classes];
    for s in samples {
        if s.label < num_classes {
            counts[s.label] += 1;
        }
    }

    let non_zero_classes = counts.iter().filter(|&&c| c > 0).count();
    if depth >= max_depth || samples.len() < min_samples_split || non_zero_classes <= 1 {
        return RfNode::Leaf {
            probs: leaf_probs(&counts, num_classes),
        };
    }

    let parent_gini = gini_impurity(&counts, samples.len());
    let mut feat_indices: Vec<usize> = (0..feature_count).collect();
    feat_indices.shuffle(rng);
    feat_indices.truncate(m_try.max(1));

    let mut best_gain = 0.0f32;
    let mut best_feat = 0usize;
    let mut best_thresh = 0.0f32;

    for &f_idx in &feat_indices {
        let mut pairs: Vec<(f32, usize)> = samples
            .iter()
            .filter_map(|s| {
                let v = s.features.get(f_idx).copied().unwrap_or(0.0);
                if v.is_finite() {
                    Some((v, s.label))
                } else {
                    None
                }
            })
            .collect();

        if pairs.len() < 2 {
            continue;
        }
        pairs.sort_by(|a, b| a.0.partial_cmp(&b.0).unwrap_or(std::cmp::Ordering::Equal));

        let min_v = pairs[0].0;
        let max_v = pairs[pairs.len() - 1].0;
        if (max_v - min_v).abs() < 1e-7 {
            continue;
        }

        // Fast quantile candidate thresholds (up to 16 thresholds per feature)
        let num_bins = 16usize.min(pairs.len() - 1);
        for b in 1..=num_bins {
            let pos = (b * pairs.len()) / (num_bins + 1);
            let thresh = pairs[pos].0;
            let mut left_counts = vec![0usize; num_classes];
            let mut right_counts = vec![0usize; num_classes];
            let mut left_n = 0usize;
            let mut right_n = 0usize;

            for &(val, lbl) in &pairs {
                if val <= thresh {
                    if lbl < num_classes {
                        left_counts[lbl] += 1;
                    }
                    left_n += 1;
                } else {
                    if lbl < num_classes {
                        right_counts[lbl] += 1;
                    }
                    right_n += 1;
                }
            }

            if left_n == 0 || right_n == 0 {
                continue;
            }
            let n = (left_n + right_n) as f32;
            let weighted_gini = (left_n as f32 / n) * gini_impurity(&left_counts, left_n)
                + (right_n as f32 / n) * gini_impurity(&right_counts, right_n);
            let gain = parent_gini - weighted_gini;
            if gain > best_gain {
                best_gain = gain;
                best_feat = f_idx;
                best_thresh = thresh;
            }
        }
    }

    if best_gain <= 1e-6 {
        return RfNode::Leaf {
            probs: leaf_probs(&counts, num_classes),
        };
    }

    let mut left_samples = Vec::new();
    let mut right_samples = Vec::new();
    for &s in samples {
        let v = s.features.get(best_feat).copied().unwrap_or(0.0);
        if v <= best_thresh {
            left_samples.push(s);
        } else {
            right_samples.push(s);
        }
    }

    if left_samples.is_empty() || right_samples.is_empty() {
        return RfNode::Leaf {
            probs: leaf_probs(&counts, num_classes),
        };
    }

    RfNode::Split {
        feature_idx: best_feat,
        threshold: best_thresh,
        left: Box::new(build_tree(
            &left_samples,
            num_classes,
            feature_count,
            m_try,
            depth + 1,
            max_depth,
            min_samples_split,
            rng,
        )),
        right: Box::new(build_tree(
            &right_samples,
            num_classes,
            feature_count,
            m_try,
            depth + 1,
            max_depth,
            min_samples_split,
            rng,
        )),
    }
}

pub fn train_random_forest(
    samples: &[TrainingSample],
    feature_count: usize,
    num_classes: usize,
    n_trees: usize,
    max_depth: usize,
) -> RandomForestModel {
    train_random_forest_seeded(samples, feature_count, num_classes, n_trees, max_depth, 42)
}

pub fn train_random_forest_seeded(
    samples: &[TrainingSample],
    feature_count: usize,
    num_classes: usize,
    n_trees: usize,
    max_depth: usize,
    seed: u64,
) -> RandomForestModel {
    let mut rng = StdRng::seed_from_u64(seed);
    let m_try = ((feature_count as f32).sqrt().round() as usize).clamp(1, feature_count.max(1));
    let mut trees = Vec::with_capacity(n_trees.max(1));

    for _ in 0..n_trees.max(1) {
        // Bootstrap sample (with replacement)
        let mut bag: Vec<&TrainingSample> = Vec::with_capacity(samples.len());
        for _ in 0..samples.len() {
            let idx = rng.gen_range(0..samples.len());
            bag.push(&samples[idx]);
        }
        let tree = build_tree(
            &bag,
            num_classes,
            feature_count,
            m_try,
            0,
            max_depth.clamp(3, 18),
            4,
            &mut rng,
        );
        trees.push(tree);
    }

    RandomForestModel {
        trees,
        feature_count,
        num_classes,
        max_depth,
        feature_settings: None,
    }
}

fn predict_tree<'a>(node: &'a RfNode, features: &[f32]) -> &'a [f32] {
    match node {
        RfNode::Leaf { probs } => probs,
        RfNode::Split {
            feature_idx,
            threshold,
            left,
            right,
        } => {
            let v = features.get(*feature_idx).copied().unwrap_or(0.0);
            if v <= *threshold {
                predict_tree(left, features)
            } else {
                predict_tree(right, features)
            }
        }
    }
}

pub fn predict_rf(model: &RandomForestModel, features: &[f32]) -> (usize, Vec<f32>) {
    let mut avg_probs = vec![0.0f32; model.num_classes.max(1)];
    if model.trees.is_empty() {
        return (0, avg_probs);
    }
    for tree in &model.trees {
        let p = predict_tree(tree, features);
        for (i, &val) in p.iter().take(avg_probs.len()).enumerate() {
            avg_probs[i] += val;
        }
    }
    let inv = 1.0 / model.trees.len() as f32;
    let mut best_cls = 0usize;
    let mut best_p = -1.0f32;
    for (i, val) in avg_probs.iter_mut().enumerate() {
        *val *= inv;
        if *val > best_p {
            best_p = *val;
            best_cls = i;
        }
    }
    (best_cls, avg_probs)
}

pub fn evaluate_rf(model: &RandomForestModel, samples: &[TrainingSample]) -> f32 {
    if samples.is_empty() {
        return 0.0;
    }
    let correct = samples
        .iter()
        .filter(|s| predict_rf(model, &s.features).0 == s.label)
        .count();
    correct as f32 / samples.len() as f32
}

pub fn save_rf_model(model: &RandomForestModel, path: &str) -> Result<(), String> {
    let tmp = format!("{}.tmp", path);
    let json = serde_json::to_string(model).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

pub fn load_rf_model(path: &str) -> Result<RandomForestModel, String> {
    let json = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&json).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_random_forest_separates_non_linear_clusters() {
        let samples = vec![
            TrainingSample { features: vec![0.1, 0.2, 5.0], label: 0 },
            TrainingSample { features: vec![0.15, 0.25, 4.8], label: 0 },
            TrainingSample { features: vec![0.2, 0.1, 5.2], label: 0 },
            TrainingSample { features: vec![0.85, 0.9, 1.0], label: 1 },
            TrainingSample { features: vec![0.9, 0.85, 1.1], label: 1 },
            TrainingSample { features: vec![0.8, 0.88, 0.9], label: 1 },
        ];
        let model = train_random_forest(&samples, 3, 2, 16, 6);
        assert!(evaluate_rf(&model, &samples) >= 0.99);
        assert_eq!(predict_rf(&model, &[0.12, 0.18, 5.1]).0, 0);
        assert_eq!(predict_rf(&model, &[0.87, 0.86, 1.05]).0, 1);
    }
}
