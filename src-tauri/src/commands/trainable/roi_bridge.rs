use std::path::Path;
use tauri::State;

use crate::commands::roi::RoiState;
use crate::roi::{Point2D, RoiItem, RoiShape};

#[derive(serde::Deserialize)]
pub struct TrainableShapeForRoi {
    pub label: String,
    pub shape_type: String,
    pub points: Vec<Vec<f64>>,
    pub color: String,
}

#[derive(serde::Serialize)]
pub struct ImportedRoiShape {
    pub label: String,
    pub shape_type: String,
    pub points: Vec<Vec<f64>>,
    pub color: String,
}

#[tauri::command]
pub fn trainable_send_to_rois(
    image_path: String,
    shapes: Vec<TrainableShapeForRoi>,
    roi_state: State<'_, RoiState>,
) -> Result<usize, String> {
    let slide_name = Path::new(&image_path)
        .file_name()
        .and_then(|n| n.to_str())
        .map(|s| s.to_string());
    let mut added = 0usize;

    for (idx, s) in shapes.iter().enumerate() {
        let roi_shape = match s.shape_type.as_str() {
            "rectangle" if s.points.len() >= 2 => {
                let x1 = s.points[0][0].min(s.points[1][0]);
                let y1 = s.points[0][1].min(s.points[1][1]);
                let w = (s.points[1][0] - s.points[0][0]).abs().max(1.0);
                let h = (s.points[1][1] - s.points[0][1]).abs().max(1.0);
                RoiShape::Rectangle {
                    x: x1,
                    y: y1,
                    width: w,
                    height: h,
                }
            }
            "circle" if s.points.len() >= 2 => {
                let r = (s.points[1][0] - s.points[0][0])
                    .hypot(s.points[1][1] - s.points[0][1])
                    .max(1.0);
                RoiShape::Ellipse {
                    center_x: s.points[0][0],
                    center_y: s.points[0][1],
                    radius_x: r,
                    radius_y: r,
                }
            }
            "point" if !s.points.is_empty() => RoiShape::Point {
                point: Point2D {
                    x: s.points[0][0],
                    y: s.points[0][1],
                },
            },
            "line" | "linestrip" if s.points.len() >= 2 => RoiShape::Polyline {
                points: s
                    .points
                    .iter()
                    .map(|p| Point2D { x: p[0], y: p[1] })
                    .collect(),
            },
            _ if s.points.len() >= 3 => RoiShape::Polygon {
                points: s
                    .points
                    .iter()
                    .map(|p| Point2D { x: p[0], y: p[1] })
                    .collect(),
            },
            _ => continue,
        };

        let item = RoiItem {
            id: String::new(),
            name: format!("Trainable #{} ({})", idx + 1, s.label),
            shape: roi_shape,
            color: s.color.clone(),
            group_name: "Trainable".to_string(),
            slide_id: slide_name.clone(),
            parent_id: None,
            class_id: None,
            class_name: Some(s.label.clone()),
            is_visible: true,
            is_locked: false,
            tags: vec!["trainable".to_string()],
            notes: Some(format!("From {}", image_path)),
            measurements: None,
        };
        roi_state.manager.add(item, None);
        added += 1;
    }

    Ok(added)
}

#[tauri::command]
pub fn trainable_import_from_rois(
    roi_state: State<'_, RoiState>,
) -> Result<Vec<ImportedRoiShape>, String> {
    let items = roi_state.manager.list(None);
    let mut out = Vec::new();
    for item in items {
        let label = item.class_name.clone().unwrap_or_else(|| {
            if item.group_name.is_empty() {
                "Tissue".to_string()
            } else {
                item.group_name.clone()
            }
        });
        let (shape_type, points) = match item.shape {
            RoiShape::Rectangle {
                x,
                y,
                width,
                height,
            } => (
                "rectangle".to_string(),
                vec![vec![x, y], vec![x + width, y + height]],
            ),
            RoiShape::Ellipse {
                center_x,
                center_y,
                radius_x,
                radius_y,
            } => (
                "circle".to_string(),
                vec![
                    vec![center_x, center_y],
                    vec![center_x + radius_x.max(radius_y), center_y],
                ],
            ),
            RoiShape::Polygon { points } => (
                "polygon".to_string(),
                points.into_iter().map(|p| vec![p.x, p.y]).collect(),
            ),
            RoiShape::Polyline { points } => (
                "linestrip".to_string(),
                points.into_iter().map(|p| vec![p.x, p.y]).collect(),
            ),
            RoiShape::Point { point } => ("point".to_string(), vec![vec![point.x, point.y]]),
            RoiShape::MultiPoint { points } => (
                "point".to_string(),
                points.into_iter().take(1).map(|p| vec![p.x, p.y]).collect(),
            ),
        };
        if !points.is_empty() {
            out.push(ImportedRoiShape {
                label,
                shape_type,
                points,
                color: item.color,
            });
        }
    }
    Ok(out)
}
