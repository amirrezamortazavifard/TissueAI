use rand::rngs::StdRng;
use rand::seq::SliceRandom;
use rand::{Rng, SeedableRng};
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrainingSettings {
    pub hidden_layers: Vec<usize>,
    pub learning_rate: f32,
    pub epochs: usize,
    pub batch_size: usize,
}

impl Default for TrainingSettings {
    fn default() -> Self {
        Self {
            hidden_layers: vec![64, 32],
            learning_rate: 0.001,
            epochs: 100,
            batch_size: 32,
        }
    }
}

#[allow(dead_code)]
#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrainingResult {
    pub loss_history: Vec<f32>,
    pub accuracy: f32,
    pub num_classes: usize,
    pub feature_count: usize,
    pub epochs_trained: usize,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct MlpModel {
    pub weights: Vec<Vec<Vec<f32>>>,
    pub biases: Vec<Vec<f32>>,
    pub feature_count: usize,
    pub num_classes: usize,
    pub hidden_layers: Vec<usize>,
    #[serde(default)]
    pub feature_settings: Option<super::feature_extractor::FeatureSettings>,
    #[serde(default)]
    pub feature_means: Vec<f32>,
    #[serde(default)]
    pub feature_stds: Vec<f32>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct ClassInfo {
    pub id: u32,
    pub name: String,
    pub color: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct TrainingSample {
    pub features: Vec<f32>,
    pub label: usize,
}

pub struct AdamOptimizer {
    m_w: Vec<Vec<Vec<f32>>>,
    v_w: Vec<Vec<Vec<f32>>>,
    m_b: Vec<Vec<f32>>,
    v_b: Vec<Vec<f32>>,
    t: usize,
    beta1: f32,
    beta2: f32,
    epsilon: f32,
}

impl AdamOptimizer {
    pub fn new(model: &MlpModel) -> Self {
        let m_w: Vec<Vec<Vec<f32>>> = model
            .weights
            .iter()
            .map(|l| l.iter().map(|r| vec![0.0; r.len()]).collect())
            .collect();
        let v_w = m_w.clone();
        let m_b: Vec<Vec<f32>> = model.biases.iter().map(|b| vec![0.0; b.len()]).collect();
        let v_b = m_b.clone();
        Self {
            m_w,
            v_w,
            m_b,
            v_b,
            t: 0,
            beta1: 0.9,
            beta2: 0.999,
            epsilon: 1e-8,
        }
    }

    fn update(
        &mut self,
        model: &mut MlpModel,
        grad_w: &[Vec<Vec<f32>>],
        grad_b: &[Vec<f32>],
        lr: f32,
    ) {
        self.t += 1;
        let t = self.t as f32;
        let bc1 = 1.0 - self.beta1.powf(t);
        let bc2 = 1.0 - self.beta2.powf(t);
        let l2_decay = 1e-4f32;

        for l in 0..model.weights.len() {
            for i in 0..model.weights[l].len() {
                for j in 0..model.weights[l][i].len() {
                    let g = (grad_w[l][i][j] + l2_decay * model.weights[l][i][j]).clamp(-5.0, 5.0);
                    self.m_w[l][i][j] = self.beta1 * self.m_w[l][i][j] + (1.0 - self.beta1) * g;
                    self.v_w[l][i][j] =
                        self.beta2 * self.v_w[l][i][j] + (1.0 - self.beta2) * g * g;
                    let mw = self.m_w[l][i][j] / bc1;
                    let vw = self.v_w[l][i][j] / bc2;
                    let step = lr * mw / (vw.sqrt() + self.epsilon);
                    if step.is_finite() {
                        model.weights[l][i][j] -= step;
                    }
                }
                let gb = grad_b[l][i].clamp(-5.0, 5.0);
                self.m_b[l][i] = self.beta1 * self.m_b[l][i] + (1.0 - self.beta1) * gb;
                self.v_b[l][i] = self.beta2 * self.v_b[l][i] + (1.0 - self.beta2) * gb * gb;
                let mb = self.m_b[l][i] / bc1;
                let vb = self.v_b[l][i] / bc2;
                let b_step = lr * mb / (vb.sqrt() + self.epsilon);
                if b_step.is_finite() {
                    model.biases[l][i] -= b_step;
                }
            }
        }
    }
}

fn relu(x: f32) -> f32 {
    x.max(0.0)
}

fn relu_deriv(x: f32) -> f32 {
    if x > 0.0 {
        1.0
    } else {
        0.0
    }
}

fn softmax(logits: &[f32]) -> Vec<f32> {
    if logits.is_empty() {
        return Vec::new();
    }
    let max = logits
        .iter()
        .copied()
        .filter(|v| v.is_finite())
        .fold(f32::NEG_INFINITY, f32::max);
    let anchor = if max.is_finite() { max } else { 0.0 };
    let exps: Vec<f32> = logits
        .iter()
        .map(|&x| {
            if x.is_finite() {
                (x - anchor).clamp(-50.0, 50.0).exp()
            } else {
                0.0
            }
        })
        .collect();
    let sum: f32 = exps.iter().sum::<f32>().max(1e-8);
    exps.iter().map(|&x| x / sum).collect()
}

pub fn fit_feature_stats(samples: &[TrainingSample], feature_count: usize) -> (Vec<f32>, Vec<f32>) {
    if samples.is_empty() || feature_count == 0 {
        return (vec![0.0; feature_count], vec![1.0; feature_count]);
    }
    let mut means = vec![0.0f64; feature_count];
    for s in samples {
        for (i, v) in s.features.iter().take(feature_count).enumerate() {
            if v.is_finite() {
                means[i] += *v as f64;
            }
        }
    }
    let n = samples.len() as f64;
    for m in &mut means {
        *m /= n;
    }

    let mut vars = vec![0.0f64; feature_count];
    for s in samples {
        for (i, v) in s.features.iter().take(feature_count).enumerate() {
            if v.is_finite() {
                let d = *v as f64 - means[i];
                vars[i] += d * d;
            }
        }
    }

    let means_f32: Vec<f32> = means.into_iter().map(|m| m as f32).collect();
    let stds_f32: Vec<f32> = vars
        .into_iter()
        .map(|v| ((v / n).sqrt() as f32).max(1e-4))
        .collect();
    (means_f32, stds_f32)
}

#[inline]
pub fn standardize_features(features: &[f32], means: &[f32], stds: &[f32]) -> Vec<f32> {
    if means.len() != features.len() || stds.len() != features.len() {
        return features.to_vec();
    }
    features
        .iter()
        .enumerate()
        .map(|(i, &x)| {
            let v = if x.is_finite() { x } else { means[i] };
            ((v - means[i]) / stds[i].max(1e-4)).clamp(-8.0, 8.0)
        })
        .collect()
}

pub fn initialize_mlp(feature_count: usize, num_classes: usize, hidden_layers: &[usize]) -> MlpModel {
    let mut rng = StdRng::seed_from_u64(42);
    let mut weights = Vec::new();
    let mut biases = Vec::new();

    let mut prev_size = feature_count.max(1);
    let mut layer_sizes = hidden_layers.to_vec();
    layer_sizes.push(num_classes.max(2));

    for &size in &layer_sizes {
        let safe_size = size.max(1);
        let scale = (2.0 / prev_size as f32).sqrt();
        let w: Vec<Vec<f32>> = (0..safe_size)
            .map(|_| (0..prev_size).map(|_| rng.gen_range(-scale..scale)).collect())
            .collect();
        let b = vec![0.0; safe_size];
        weights.push(w);
        biases.push(b);
        prev_size = safe_size;
    }

    MlpModel {
        weights,
        biases,
        feature_count,
        num_classes,
        hidden_layers: hidden_layers.to_vec(),
        feature_settings: None,
        feature_means: vec![0.0; feature_count],
        feature_stds: vec![1.0; feature_count],
    }
}

struct LayerActivations {
    pre_activations: Vec<Vec<f32>>,
    activations: Vec<Vec<f32>>,
}

fn forward_standardized(model: &MlpModel, input: &[f32]) -> (Vec<f32>, LayerActivations) {
    let mut current = standardize_features(input, &model.feature_means, &model.feature_stds);
    let mut pre_acts = Vec::new();
    let mut acts = Vec::new();
    acts.push(current.clone());

    for l in 0..model.weights.len() {
        let mut output = vec![0.0; model.weights[l].len()];
        for i in 0..model.weights[l].len() {
            let mut sum = model.biases[l][i];
            for j in 0..current.len().min(model.weights[l][i].len()) {
                sum += model.weights[l][i][j] * current[j];
            }
            output[i] = sum;
        }
        pre_acts.push(output.clone());
        if l < model.weights.len() - 1 {
            output = output.iter().map(|&x| relu(x)).collect();
        } else {
            output = softmax(&output);
        }
        current = output;
        acts.push(current.clone());
    }

    (
        current,
        LayerActivations {
            pre_activations: pre_acts,
            activations: acts,
        },
    )
}

fn cross_entropy_loss(predictions: &[f32], label: usize) -> f32 {
    let safe_p = predictions.get(label).copied().unwrap_or(0.0);
    -(safe_p + 1e-8).ln()
}

fn argmax_safe(vals: &[f32]) -> usize {
    let mut best_idx = 0usize;
    let mut best_val = f32::NEG_INFINITY;
    for (i, &v) in vals.iter().enumerate() {
        if v.is_finite() && v > best_val {
            best_val = v;
            best_idx = i;
        }
    }
    best_idx
}

pub fn evaluate_samples(model: &MlpModel, samples: &[TrainingSample]) -> (f32, f32) {
    if samples.is_empty() {
        return (0.0, 0.0);
    }
    let mut total_loss = 0.0f32;
    let mut correct = 0usize;
    for sample in samples {
        let (probs, _) = forward_standardized(model, &sample.features);
        total_loss += cross_entropy_loss(&probs, sample.label);
        if argmax_safe(&probs) == sample.label {
            correct += 1;
        }
    }
    (
        total_loss / samples.len() as f32,
        correct as f32 / samples.len() as f32,
    )
}

pub fn train_epoch_with_optimizer(
    model: &mut MlpModel,
    optimizer: &mut AdamOptimizer,
    samples: &[TrainingSample],
    batch_size: usize,
    learning_rate: f32,
) -> (f32, f32) {
    if samples.is_empty() {
        return (0.0, 0.0);
    }
    let mut rng = StdRng::seed_from_u64(42);
    let num_layers = model.weights.len();
    let mut indices: Vec<usize> = (0..samples.len()).collect();
    indices.shuffle(&mut rng);

    let mut epoch_loss = 0.0f32;
    let mut correct = 0usize;
    let mut total = 0usize;
    let bs = batch_size.max(1);

    for chunk in indices.chunks(bs) {
        let mut grad_w: Vec<Vec<Vec<f32>>> = model
            .weights
            .iter()
            .map(|l| l.iter().map(|r| vec![0.0; r.len()]).collect())
            .collect();
        let mut grad_b: Vec<Vec<f32>> = model.biases.iter().map(|b| vec![0.0; b.len()]).collect();

        for &idx in chunk {
            let sample = &samples[idx];
            if sample.label >= model.num_classes {
                continue;
            }
            let (prediction, acts) = forward_standardized(model, &sample.features);
            let loss = cross_entropy_loss(&prediction, sample.label);
            epoch_loss += loss;
            total += 1;

            let predicted_class = argmax_safe(&prediction);
            if predicted_class == sample.label {
                correct += 1;
            }

            let mut delta = vec![0.0; model.num_classes];
            for c in 0..model.num_classes {
                delta[c] = prediction[c] - if c == sample.label { 1.0 } else { 0.0 };
            }

            for l in (0..num_layers).rev() {
                let input = &acts.activations[l];
                let mut new_delta = vec![0.0; input.len()];

                for i in 0..model.weights[l].len() {
                    for j in 0..input.len().min(model.weights[l][i].len()) {
                        grad_w[l][i][j] += delta[i] * input[j];
                    }
                    grad_b[l][i] += delta[i];
                }

                if l > 0 {
                    for j in 0..input.len() {
                        let mut sum = 0.0;
                        for i in 0..model.weights[l].len() {
                            if j < model.weights[l][i].len() {
                                sum += model.weights[l][i][j] * delta[i];
                            }
                        }
                        new_delta[j] = sum * relu_deriv(acts.pre_activations[l - 1][j]);
                    }
                    delta = new_delta;
                }
            }
        }

        let chunk_len = chunk.len().max(1) as f32;
        for l in 0..num_layers {
            for i in 0..grad_w[l].len() {
                for j in 0..grad_w[l][i].len() {
                    grad_w[l][i][j] /= chunk_len;
                }
                grad_b[l][i] /= chunk_len;
            }
        }

        optimizer.update(model, &grad_w, &grad_b, learning_rate);
    }

    let avg_loss = if total > 0 {
        epoch_loss / total as f32
    } else {
        0.0
    };
    let acc = if total > 0 {
        correct as f32 / total as f32
    } else {
        0.0
    };
    (avg_loss, acc)
}

#[allow(dead_code)]
pub fn train_model(
    model: &mut MlpModel,
    samples: &[TrainingSample],
    settings: &TrainingSettings,
) -> TrainingResult {
    let (means, stds) = fit_feature_stats(samples, model.feature_count);
    model.feature_means = means;
    model.feature_stds = stds;

    let mut optimizer = AdamOptimizer::new(model);
    let mut loss_history = Vec::with_capacity(settings.epochs);
    let mut final_accuracy = 0.0f32;

    for _epoch in 0..settings.epochs {
        let (avg_loss, acc) = train_epoch_with_optimizer(
            model,
            &mut optimizer,
            samples,
            settings.batch_size,
            settings.learning_rate,
        );
        loss_history.push(avg_loss);
        final_accuracy = acc;
    }

    TrainingResult {
        loss_history,
        accuracy: final_accuracy,
        num_classes: model.num_classes,
        feature_count: model.feature_count,
        epochs_trained: settings.epochs,
    }
}

pub fn predict(model: &MlpModel, features: &[f32]) -> (usize, Vec<f32>) {
    let (probs, _) = forward_standardized(model, features);
    let predicted_class = argmax_safe(&probs);
    (predicted_class, probs)
}

pub fn save_model(model: &MlpModel, path: &str) -> Result<(), String> {
    let tmp = format!("{}.tmp", path);
    let json = serde_json::to_string_pretty(model).map_err(|e| e.to_string())?;
    std::fs::write(&tmp, &json).map_err(|e| e.to_string())?;
    std::fs::rename(&tmp, path).map_err(|e| {
        let _ = std::fs::remove_file(&tmp);
        e.to_string()
    })
}

pub fn load_model(path: &str) -> Result<MlpModel, String> {
    let json = std::fs::read_to_string(path).map_err(|e| e.to_string())?;
    serde_json::from_str(&json).map_err(|e| e.to_string())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_zscore_standardization_trains_separable_classes() {
        let mut model = initialize_mlp(3, 2, &[16, 8]);
        // Feature 2 has 1000x larger scale than Feature 0; Z-score normalization must prevent saturation
        let samples = vec![
            TrainingSample { features: vec![0.1, 0.2, 500.0], label: 0 },
            TrainingSample { features: vec![0.12, 0.18, 520.0], label: 0 },
            TrainingSample { features: vec![0.85, 0.88, 510.0], label: 1 },
            TrainingSample { features: vec![0.9, 0.92, 495.0], label: 1 },
        ];
        let settings = TrainingSettings {
            hidden_layers: vec![16, 8],
            learning_rate: 0.02,
            epochs: 40,
            batch_size: 4,
        };
        let res = train_model(&mut model, &samples, &settings);
        assert!(res.accuracy >= 0.99);
        assert_eq!(model.feature_means.len(), 3);
        let (c0, _) = predict(&model, &[0.11, 0.19, 505.0]);
        let (c1, _) = predict(&model, &[0.88, 0.90, 505.0]);
        assert_eq!(c0, 0);
        assert_eq!(c1, 1);
    }
}
