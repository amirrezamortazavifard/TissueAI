use crate::roi::geometry::Point2D;
use serde::{Deserialize, Serialize};

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
pub enum PixelType {
    Background = 0,
    Endpoint = 1,
    Slab = 2,
    Junction = 3,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkeletonBranch {
    pub id: usize,
    pub start: Point2D,
    pub end: Point2D,
    pub length_pixels: f64,
    pub length_um: f64,
    pub euclidean_length_um: f64,
    pub tortuosity: f64,
    pub pixel_count: usize,
    pub is_closed_loop: bool,
    pub points: Vec<Point2D>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SkeletonStats {
    pub endpoint_count: usize,
    pub junction_count: usize,
    pub slab_count: usize,
    pub branch_count: usize,
    pub total_length_pixels: f64,
    pub total_length_um: f64,
    pub mean_branch_length_um: f64,
    pub mean_tortuosity: f64,
    pub junction_to_endpoint_ratio: f64,
    pub branches: Vec<SkeletonBranch>,
}

pub struct SkeletonAnalyzer;

impl SkeletonAnalyzer {
    /// Classifies each skeleton pixel as Endpoint, Slab, or Junction (SKEL-02)
    pub fn classify_pixels(skeleton: &[bool], width: usize, height: usize) -> Vec<PixelType> {
        let mut types = vec![PixelType::Background; width * height];
        if width < 3 || height < 3 || skeleton.len() < width * height {
            return types;
        }

        for y in 1..(height - 1) {
            for x in 1..(width - 1) {
                let idx = y * width + x;
                if !skeleton[idx] {
                    continue;
                }

                let mut n = 0;
                for dy in [-1isize, 0, 1] {
                    for dx in [-1isize, 0, 1] {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = (x as isize + dx) as usize;
                        let ny = (y as isize + dy) as usize;
                        if skeleton[ny * width + nx] {
                            n += 1;
                        }
                    }
                }

                types[idx] = match n {
                    0 | 1 => PixelType::Endpoint,
                    2 => PixelType::Slab,
                    _ => PixelType::Junction,
                };
            }
        }

        types
    }

    /// Iteratively prunes terminal spurs shorter than `min_branch_px` ending at an Endpoint.
    pub fn prune_spurs(
        skeleton: &[bool],
        width: usize,
        height: usize,
        min_branch_px: usize,
    ) -> Vec<bool> {
        let mut out = skeleton.to_vec();
        if min_branch_px <= 1 || width < 3 || height < 3 || out.len() < width * height {
            return out;
        }

        for _ in 0..8 {
            let types = Self::classify_pixels(&out, width, height);
            let mut removed_any = false;

            for y in 1..(height - 1) {
                for x in 1..(width - 1) {
                    let start_idx = y * width + x;
                    if !out[start_idx] || types[start_idx] != PixelType::Endpoint {
                        continue;
                    }

                    // Walk from Endpoint until hitting a Junction or another Endpoint
                    let mut path = vec![start_idx];
                    let mut curr = start_idx;
                    let mut prev = usize::MAX;
                    let mut hit_junction = false;

                    while path.len() <= min_branch_px + 2 {
                        let cx = curr % width;
                        let cy = curr / width;
                        let mut next_opt = None;
                        for dy in [-1isize, 0, 1] {
                            for dx in [-1isize, 0, 1] {
                                if dx == 0 && dy == 0 {
                                    continue;
                                }
                                let nx = cx as isize + dx;
                                let ny = cy as isize + dy;
                                if nx < 0 || ny < 0 || nx >= width as isize || ny >= height as isize
                                {
                                    continue;
                                }
                                let nidx = ny as usize * width + nx as usize;
                                if nidx != prev && out[nidx] {
                                    next_opt = Some(nidx);
                                    break;
                                }
                            }
                            if next_opt.is_some() {
                                break;
                            }
                        }

                        match next_opt {
                            Some(nidx) => {
                                if types[nidx] == PixelType::Junction {
                                    hit_junction = true;
                                    break;
                                }
                                path.push(nidx);
                                prev = curr;
                                curr = nidx;
                                if types[nidx] == PixelType::Endpoint {
                                    break;
                                }
                            }
                            None => break,
                        }
                    }

                    // Prune terminal spur attached to a junction if shorter than threshold
                    if hit_junction && path.len() < min_branch_px {
                        for pidx in path {
                            out[pidx] = false;
                        }
                        removed_any = true;
                    }
                }
            }

            // Also prune 1-pixel lateral T-bumps whose neighbors all lie on a single cardinal row/col
            for y in 1..(height - 1) {
                for x in 1..(width - 1) {
                    let idx = y * width + x;
                    if !out[idx] {
                        continue;
                    }
                    let mut nbrs = Vec::new();
                    for dy in [-1isize, 0, 1] {
                        for dx in [-1isize, 0, 1] {
                            if (dx != 0 || dy != 0)
                                && out[(y as isize + dy) as usize * width
                                    + (x as isize + dx) as usize]
                            {
                                nbrs.push((dx, dy));
                            }
                        }
                    }
                    if (2..=3).contains(&nbrs.len()) {
                        let same_side = nbrs.iter().all(|&(dx, _)| dx == 1)
                            || nbrs.iter().all(|&(dx, _)| dx == -1)
                            || nbrs.iter().all(|&(_, dy)| dy == 1)
                            || nbrs.iter().all(|&(_, dy)| dy == -1);
                        if same_side && min_branch_px >= 2 {
                            out[idx] = false;
                            removed_any = true;
                        }
                    }
                }
            }

            if !removed_any {
                break;
            }
        }

        out
    }

    /// Traces and measures skeleton branches (including junction hubs and closed loops)
    pub fn analyze(
        skeleton: &[bool],
        width: usize,
        height: usize,
        pixel_size_um: f64,
    ) -> SkeletonStats {
        let types = Self::classify_pixels(skeleton, width, height);
        let px_scale = if pixel_size_um > 0.0 {
            pixel_size_um
        } else {
            1.0
        };

        let mut endpoint_count = 0;
        let mut junction_count = 0;
        let mut slab_count = 0;

        for &t in &types {
            match t {
                PixelType::Endpoint => endpoint_count += 1,
                PixelType::Junction => junction_count += 1,
                PixelType::Slab => slab_count += 1,
                PixelType::Background => {}
            }
        }

        // Track visited Slab pixels and traversed direct Hub-to-Hub edges cleanly
        let mut visited_slab = vec![false; width * height];
        let mut visited_direct_edges = std::collections::HashSet::<(usize, usize)>::new();
        let mut branches = Vec::new();
        let mut total_len_px = 0.0f64;

        let build_branch =
            |id: usize, pts: Vec<Point2D>, len_px: f64, is_loop: bool| -> SkeletonBranch {
                let start = pts.first().cloned().unwrap_or(Point2D { x: 0.0, y: 0.0 });
                let end = pts.last().cloned().unwrap_or(Point2D { x: 0.0, y: 0.0 });
                let euclid_px = ((end.x - start.x).powi(2) + (end.y - start.y).powi(2)).sqrt();
                let length_um = len_px * px_scale;
                let euclidean_length_um = euclid_px * px_scale;
                let tortuosity = if !is_loop && euclid_px > 1.0 {
                    (len_px / euclid_px).max(1.0)
                } else {
                    1.0
                };
                let pixel_count = pts.len();
                SkeletonBranch {
                    id,
                    start,
                    end,
                    length_pixels: len_px,
                    length_um,
                    euclidean_length_um,
                    tortuosity,
                    pixel_count,
                    is_closed_loop: is_loop,
                    points: pts,
                }
            };

        // Pass 1: Trace all branches starting from Endpoints or Junctions
        for y in 1..(height.saturating_sub(1)) {
            for x in 1..(width.saturating_sub(1)) {
                let start_idx = y * width + x;
                if types[start_idx] != PixelType::Endpoint
                    && types[start_idx] != PixelType::Junction
                {
                    continue;
                }

                for dy in [-1isize, 0, 1] {
                    for dx in [-1isize, 0, 1] {
                        if dx == 0 && dy == 0 {
                            continue;
                        }
                        let nx = (x as isize + dx) as usize;
                        let ny = (y as isize + dy) as usize;
                        let next_idx = ny * width + nx;
                        if !skeleton[next_idx] {
                            continue;
                        }

                        // Direct Hub-to-Hub or Hub-to-Endpoint adjacency (no slabs in between)
                        if types[next_idx] != PixelType::Slab {
                            let edge = if start_idx < next_idx {
                                (start_idx, next_idx)
                            } else {
                                (next_idx, start_idx)
                            };
                            if visited_direct_edges.insert(edge) {
                                let len = ((dx * dx + dy * dy) as f64).sqrt();
                                total_len_px += len;
                                let pts = vec![
                                    Point2D {
                                        x: x as f64,
                                        y: y as f64,
                                    },
                                    Point2D {
                                        x: nx as f64,
                                        y: ny as f64,
                                    },
                                ];
                                branches.push(build_branch(branches.len() + 1, pts, len, false));
                            }
                            continue;
                        }

                        if visited_slab[next_idx] {
                            continue;
                        }

                        visited_slab[next_idx] = true;
                        let mut curr_x = nx;
                        let mut curr_y = ny;
                        let mut prev_idx = start_idx;
                        let mut branch_len = ((dx * dx + dy * dy) as f64).sqrt();
                        let mut pts = vec![
                            Point2D {
                                x: x as f64,
                                y: y as f64,
                            },
                            Point2D {
                                x: nx as f64,
                                y: ny as f64,
                            },
                        ];

                        while types[curr_y * width + curr_x] == PixelType::Slab {
                            let curr_idx = curr_y * width + curr_x;
                            let mut next_step: Option<(usize, usize, f64, bool)> = None;

                            // Prefer unvisited slab first; otherwise connect to ending Hub/Endpoint
                            'outer: for prefer_slab in [true, false] {
                                for sdy in [-1isize, 0, 1] {
                                    for sdx in [-1isize, 0, 1] {
                                        if sdx == 0 && sdy == 0 {
                                            continue;
                                        }
                                        let snx = curr_x as isize + sdx;
                                        let sny = curr_y as isize + sdy;
                                        if snx < 0
                                            || sny < 0
                                            || snx >= width as isize
                                            || sny >= height as isize
                                        {
                                            continue;
                                        }
                                        let snxu = snx as usize;
                                        let snyu = sny as usize;
                                        let s_idx = snyu * width + snxu;
                                        if s_idx == prev_idx || !skeleton[s_idx] {
                                            continue;
                                        }
                                        let is_slab = types[s_idx] == PixelType::Slab;
                                        if prefer_slab && is_slab && !visited_slab[s_idx] {
                                            next_step = Some((
                                                snxu,
                                                snyu,
                                                ((sdx * sdx + sdy * sdy) as f64).sqrt(),
                                                true,
                                            ));
                                            break 'outer;
                                        } else if !prefer_slab && !is_slab {
                                            next_step = Some((
                                                snxu,
                                                snyu,
                                                ((sdx * sdx + sdy * sdy) as f64).sqrt(),
                                                false,
                                            ));
                                            break 'outer;
                                        }
                                    }
                                }
                            }

                            match next_step {
                                Some((snx, sny, step_len, is_slab)) => {
                                    let s_idx = sny * width + snx;
                                    if is_slab {
                                        visited_slab[s_idx] = true;
                                    }
                                    branch_len += step_len;
                                    pts.push(Point2D {
                                        x: snx as f64,
                                        y: sny as f64,
                                    });
                                    prev_idx = curr_idx;
                                    curr_x = snx;
                                    curr_y = sny;
                                    if !is_slab {
                                        break;
                                    }
                                }
                                None => break,
                            }
                        }

                        total_len_px += branch_len;
                        branches.push(build_branch(branches.len() + 1, pts, branch_len, false));
                    }
                }
            }
        }

        // Pass 2: Trace closed loops composed purely of Slab pixels
        for y in 1..(height.saturating_sub(1)) {
            for x in 1..(width.saturating_sub(1)) {
                let start_idx = y * width + x;
                if !skeleton[start_idx]
                    || types[start_idx] != PixelType::Slab
                    || visited_slab[start_idx]
                {
                    continue;
                }
                visited_slab[start_idx] = true;
                let mut curr_x = x;
                let mut curr_y = y;
                let mut branch_len = 0.0f64;
                let mut pts = vec![Point2D {
                    x: x as f64,
                    y: y as f64,
                }];

                loop {
                    let mut advanced = false;
                    'loop_nbr: for sdy in [-1isize, 0, 1] {
                        for sdx in [-1isize, 0, 1] {
                            if sdx == 0 && sdy == 0 {
                                continue;
                            }
                            let snx = curr_x as isize + sdx;
                            let sny = curr_y as isize + sdy;
                            if snx < 0 || sny < 0 || snx >= width as isize || sny >= height as isize
                            {
                                continue;
                            }
                            let snxu = snx as usize;
                            let snyu = sny as usize;
                            let s_idx = snyu * width + snxu;
                            if skeleton[s_idx] && !visited_slab[s_idx] {
                                visited_slab[s_idx] = true;
                                branch_len += ((sdx * sdx + sdy * sdy) as f64).sqrt();
                                pts.push(Point2D {
                                    x: snxu as f64,
                                    y: snyu as f64,
                                });
                                curr_x = snxu;
                                curr_y = snyu;
                                advanced = true;
                                break 'loop_nbr;
                            }
                        }
                    }
                    if !advanced {
                        // Close distance back to loop start if adjacent
                        let dx = (x as isize - curr_x as isize).abs();
                        let dy = (y as isize - curr_y as isize).abs();
                        if dx <= 1 && dy <= 1 && pts.len() > 2 {
                            branch_len += ((dx * dx + dy * dy) as f64).sqrt();
                            pts.push(Point2D {
                                x: x as f64,
                                y: y as f64,
                            });
                        }
                        break;
                    }
                }

                total_len_px += branch_len;
                branches.push(build_branch(branches.len() + 1, pts, branch_len, true));
            }
        }

        let branch_count = branches.len();
        let mean_branch_length_um = if branch_count > 0 {
            (total_len_px * px_scale) / branch_count as f64
        } else {
            0.0
        };
        let mean_tortuosity = if branch_count > 0 {
            branches.iter().map(|b| b.tortuosity).sum::<f64>() / branch_count as f64
        } else {
            1.0
        };
        let junction_to_endpoint_ratio = if endpoint_count > 0 {
            junction_count as f64 / endpoint_count as f64
        } else {
            0.0
        };

        SkeletonStats {
            endpoint_count,
            junction_count,
            slab_count,
            branch_count,
            total_length_pixels: total_len_px,
            total_length_um: total_len_px * px_scale,
            mean_branch_length_um,
            mean_tortuosity,
            junction_to_endpoint_ratio,
            branches,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn test_skeleton_t_junction_and_spur_pruning() {
        // Horizontal line at y=10 (x=4..20), vertical branch downward at x=12 (y=11..18), plus short 2px spur up (y=8..9)
        let w = 24;
        let h = 24;
        let mut skel = vec![false; w * h];
        for x in 4..=20 {
            skel[10 * w + x] = true;
        }
        for y in 11..=18 {
            skel[y * w + 12] = true;
        }
        skel[9 * w + 12] = true;
        skel[8 * w + 12] = true;

        let stats_raw = SkeletonAnalyzer::analyze(&skel, w, h, 0.5);
        assert!(stats_raw.junction_count >= 1);
        assert!(stats_raw.branch_count >= 3);
        assert!(stats_raw.total_length_pixels > 20.0);

        let pruned = SkeletonAnalyzer::prune_spurs(&skel, w, h, 4);
        assert!(!pruned[8 * w + 12]);
        assert!(!pruned[9 * w + 12]);
        assert!(pruned[18 * w + 12]);
    }
}
