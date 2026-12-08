import json
import os
import shutil
import sys
import time
from pathlib import Path


def emit(obj):
    sys.stdout.write(json.dumps(obj, ensure_ascii=False) + "\n")
    sys.stdout.flush()


def safe_float(v, default=0.0):
    try:
        f = float(v)
        if f != f or f == float("inf") or f == float("-inf"):
            return default
        return f
    except Exception:
        return default


def main():
    if len(sys.argv) < 2:
        emit({"type": "error", "message": "Missing config json path"})
        sys.exit(1)

    cfg_path = Path(sys.argv[1])
    cfg = json.loads(cfg_path.read_text(encoding="utf-8"))

    data_yaml = cfg["data_yaml"]
    model_weights = cfg.get("resume_from") or cfg.get("model_weights") or "yolo26n.pt"
    epochs = int(cfg.get("epochs", 35))
    imgsz = int(cfg.get("imgsz", 640))
    batch = int(cfg.get("batch", 8))
    lr0 = float(cfg.get("lr0", 0.001))
    patience = int(cfg.get("patience", 15))
    optimizer = cfg.get("optimizer", "AdamW")
    seed = int(cfg.get("seed", 42))
    augment = bool(cfg.get("augment", True))
    project_dir = cfg["project_dir"]
    run_name = cfg.get("run_name", "run")
    stop_flag = Path(cfg["stop_flag"])
    onnx_out = Path(cfg["onnx_out"])
    class_names = cfg.get("classes", [])

    try:
        import torch
        from ultralytics import YOLO
    except Exception as exc:
        emit({"type": "error", "message": f"Failed to import torch/ultralytics: {exc}"})
        sys.exit(1)

    device = 0 if torch.cuda.is_available() else "cpu"
    emit({
        "type": "log",
        "message": f"Ultralytics runner initialized | model={model_weights} | device={'CUDA GPU' if device == 0 else 'CPU'} | imgsz={imgsz} | batch={batch}",
    })

    start_ts = time.time()
    loss_history = []
    val_loss_history = []
    best_val_loss = None
    last_val_map = None
    cancelled = False

    model = YOLO(model_weights)

    def on_epoch_end(trainer):
        nonlocal best_val_loss, last_val_map, cancelled
        if stop_flag.exists():
            trainer.stop = True
            cancelled = True

        done = int(getattr(trainer, "epoch", 0)) + 1
        tloss = getattr(trainer, "tloss", None)
        train_loss = 0.0
        if tloss is not None:
            try:
                if hasattr(tloss, "sum"):
                    train_loss = safe_float(tloss.sum().item(), 0.0)
                else:
                    train_loss = safe_float(tloss, 0.0)
            except Exception:
                train_loss = 0.0
        loss_history.append(train_loss)

        metrics = getattr(trainer, "metrics", {}) or {}
        val_map = None
        for k in ("metrics/mAP50(B)", "metrics/mAP50(M)", "metrics/mAP50"):
            if k in metrics:
                val_map = safe_float(metrics[k], 0.0)
                break
        if val_map is not None:
            last_val_map = val_map

        vloss = None
        val_box = metrics.get("val/box_loss")
        val_cls = metrics.get("val/cls_loss")
        val_dfl = metrics.get("val/dfl_loss")
        if val_box is not None or val_cls is not None:
            vloss = safe_float(val_box, 0.0) + safe_float(val_cls, 0.0) + safe_float(val_dfl, 0.0)
            val_loss_history.append(vloss)
            if best_val_loss is None or vloss < best_val_loss:
                best_val_loss = vloss

        lr_val = lr0
        try:
            if hasattr(trainer, "optimizer") and trainer.optimizer and trainer.optimizer.param_groups:
                lr_val = safe_float(trainer.optimizer.param_groups[0].get("lr", lr0), lr0)
        except Exception:
            pass

        elapsed_ms = int((time.time() - start_ts) * 1000)
        eta_ms = int((elapsed_ms / max(1, done)) * max(0, epochs - done))
        msg = f"YOLO Epoch {done}/{epochs} — Loss: {train_loss:.4f}"
        if vloss is not None:
            msg += f" | Val: {vloss:.4f}"
        if val_map is not None:
            msg += f" | mAP@0.5: {val_map * 100:.1f}%"

        emit({
            "type": "progress",
            "epoch": done,
            "total_epochs": epochs,
            "loss": train_loss,
            "val_loss": vloss,
            "val_map": val_map,
            "lr": lr_val,
            "elapsed_ms": elapsed_ms,
            "eta_ms": eta_ms,
            "best_val_loss": best_val_loss,
            "message": msg,
        })

    model.add_callback("on_fit_epoch_end", on_epoch_end)

    opt_map = {"adamw": "AdamW", "adam": "Adam", "sgd": "SGD"}
    opt_name = opt_map.get(str(optimizer).lower(), "AdamW")

    try:
        results = model.train(
            data=data_yaml,
            epochs=epochs,
            imgsz=imgsz,
            batch=batch,
            lr0=lr0,
            patience=patience,
            optimizer=opt_name,
            seed=seed,
            project=project_dir,
            name=run_name,
            exist_ok=True,
            device=device,
            augment=augment,
            verbose=False,
            workers=0,
        )
    except Exception as exc:
        emit({"type": "error", "message": f"Ultralytics training failed: {exc}"})
        sys.exit(1)

    save_dir = Path(getattr(getattr(model, "trainer", None), "save_dir", Path(project_dir) / run_name))
    best_pt = save_dir / "weights" / "best.pt"
    last_pt = save_dir / "weights" / "last.pt"
    target_pt = best_pt if best_pt.exists() else last_pt

    per_class_metrics = []
    confusion_matrix = []
    if target_pt.exists():
        try:
            eval_model = YOLO(str(target_pt))
            val_res = eval_model.val(data=data_yaml, imgsz=imgsz, device=device, verbose=False, workers=0)
            box_metrics = getattr(val_res, "box", None)
            if box_metrics is not None:
                p_arr = getattr(box_metrics, "p", [])
                r_arr = getattr(box_metrics, "r", [])
                ap50_arr = getattr(box_metrics, "ap50", [])
                for i, cname in enumerate(class_names):
                    prec = safe_float(p_arr[i], 0.0) if i < len(p_arr) else 0.0
                    rec = safe_float(r_arr[i], 0.0) if i < len(r_arr) else 0.0
                    f1 = (2.0 * prec * rec / (prec + rec)) if (prec + rec) > 0 else 0.0
                    per_class_metrics.append({
                        "class_name": cname,
                        "precision": prec,
                        "recall": rec,
                        "f1": f1,
                        "support": 0,
                    })
                    if i < len(ap50_arr) and last_val_map is None:
                        pass
            cm_obj = getattr(val_res, "confusion_matrix", None)
            if cm_obj is not None and getattr(cm_obj, "matrix", None) is not None:
                mat = cm_obj.matrix
                confusion_matrix = [[int(round(float(cell))) for cell in row] for row in mat.tolist()]
        except Exception as val_exc:
            emit({"type": "log", "message": f"Validation metric extraction skipped: {val_exc}"})

        # Export best.pt -> best.onnx for fast Rust ONNX Runtime inference
        try:
            export_model = YOLO(str(target_pt))
            export_kwargs = {"format": "onnx", "imgsz": imgsz, "simplify": True}
            if "yolo26" in str(model_weights).lower():
                export_kwargs["end2end"] = False
            try:
                exported = export_model.export(**export_kwargs)
            except TypeError:
                export_kwargs.pop("end2end", None)
                exported = export_model.export(**export_kwargs)

            exported_path = Path(str(exported))
            if exported_path.exists():
                onnx_out.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(str(exported_path), str(onnx_out))
                pt_copy = onnx_out.with_suffix(".pt")
                shutil.copy2(str(target_pt), str(pt_copy))
        except Exception as exp_exc:
            emit({"type": "error", "message": f"ONNX export failed: {exp_exc}"})
            sys.exit(1)
    elif cancelled:
        emit({
            "type": "done",
            "epochs_trained": len(loss_history),
            "loss_history": loss_history,
            "val_loss_history": val_loss_history,
            "final_loss": loss_history[-1] if loss_history else 0.0,
            "best_val_loss": best_val_loss,
            "val_map50": last_val_map,
            "model_path": "",
            "cancelled": True,
            "per_class_metrics": [],
            "confusion_matrix": [],
        })
        return

    emit({
        "type": "done",
        "epochs_trained": len(loss_history),
        "loss_history": loss_history,
        "val_loss_history": val_loss_history,
        "final_loss": loss_history[-1] if loss_history else 0.0,
        "best_val_loss": best_val_loss,
        "val_map50": last_val_map,
        "model_path": str(onnx_out) if onnx_out.exists() else "",
        "cancelled": cancelled,
        "per_class_metrics": per_class_metrics,
        "confusion_matrix": confusion_matrix,
    })


if __name__ == "__main__":
    main()
