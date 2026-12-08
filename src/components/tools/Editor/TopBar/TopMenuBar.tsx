import { useState, useRef, useEffect } from "react";

interface TopMenuBarProps {
  onNew: () => void;
  onOpen: () => void;
  onSave: () => void;
  onSaveAs: () => void;
  onExportHtml: () => void;
  onUndo: () => void;
  onRedo: () => void;
  onCutSelection: () => void;
  onCopySelection: () => void;
  onPasteSelection: () => void;
  onFillSelection: () => void;
  onDeleteSelection: () => void;
  onSelectAll: () => void;
  onDeselect: () => void;
  onZoomIn: () => void;
  onZoomOut: () => void;
  onZoomFit: () => void;
  onZoom100: () => void;
  onToggleRulers: () => void;
  onToggleGrid: () => void;
  onToggleStatusBar: () => void;
  onResize: () => void;
  onFlipH: () => void;
  onFlipV: () => void;
  onRotateLeft: () => void;
  onRotateRight: () => void;
  onRotate180: () => void;
  onCropToSelection: () => void;
  onAddLayer: () => void;
  onDuplicateLayer: () => void;
  onDeleteLayer: () => void;
  onMergeDown: () => void;
  onFlattenImage: () => void;
  onBakeAdjustments: () => void;
  onFilterBlur: () => void;
  onFilterSharpen: () => void;
  onFilterEdge: () => void;
  onFilterMedian: () => void;
  onFilterGrayscale: () => void;
  onFilterInvert: () => void;
  onAnalysisStainFull: () => void;
  onApplyScaleBar: () => void;
  onSendToRoiManager: () => void;
  onCalibrateUmPerPx: () => void;

  showRulers: boolean;
  showGrid: boolean;
  showStatusBar: boolean;
  canUndo: boolean;
  canRedo: boolean;
  hasSelection: boolean;
  hasClipboard: boolean;
  canMergeDown: boolean;
  canDeleteLayer: boolean;
  imageLoaded: boolean;
}

interface MenuDef {
  label: string;
  items: { label: string; shortcut?: string; action?: () => void; disabled?: boolean; divider?: boolean }[];
}

export default function TopMenuBar(props: TopMenuBarProps) {
  const [openMenu, setOpenMenu] = useState<string | null>(null);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const handler = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };
    document.addEventListener("mousedown", handler);
    return () => document.removeEventListener("mousedown", handler);
  }, []);

  const menus: MenuDef[] = [
    {
      label: "File",
      items: [
        { label: "New Canvas...", shortcut: "Ctrl+N", action: props.onNew },
        { label: "Open Image...", shortcut: "Ctrl+O", action: props.onOpen },
        { label: "", divider: true },
        { label: "Save...", shortcut: "Ctrl+S", action: props.onSave, disabled: !props.imageLoaded },
        { label: "Save As (PNG / JPEG)...", shortcut: "Ctrl+Shift+S", action: props.onSaveAs, disabled: !props.imageLoaded },
        { label: "", divider: true },
        { label: "Export Interactive HTML Showcase...", action: props.onExportHtml, disabled: !props.imageLoaded },
      ],
    },
    {
      label: "Edit",
      items: [
        { label: "Undo", shortcut: "Ctrl+Z", action: props.onUndo, disabled: !props.canUndo },
        { label: "Redo", shortcut: "Ctrl+Y", action: props.onRedo, disabled: !props.canRedo },
        { label: "", divider: true },
        { label: "Cut Selection", shortcut: "Ctrl+X", action: props.onCutSelection, disabled: !props.hasSelection },
        { label: "Copy Selection", shortcut: "Ctrl+C", action: props.onCopySelection, disabled: !props.hasSelection },
        { label: "Paste Selection", shortcut: "Ctrl+V", action: props.onPasteSelection, disabled: !props.imageLoaded || !props.hasClipboard },
        { label: "", divider: true },
        { label: "Fill Selection with Primary", action: props.onFillSelection, disabled: !props.hasSelection },
        { label: "Delete Selection Contents", shortcut: "Del", action: props.onDeleteSelection, disabled: !props.hasSelection },
      ],
    },
    {
      label: "Image",
      items: [
        { label: "Resize Image / Canvas...", action: props.onResize, disabled: !props.imageLoaded },
        { label: "Crop to Selection", action: props.onCropToSelection, disabled: !props.imageLoaded || !props.hasSelection },
        { label: "", divider: true },
        { label: "Flip Horizontal", action: props.onFlipH, disabled: !props.imageLoaded },
        { label: "Flip Vertical", action: props.onFlipV, disabled: !props.imageLoaded },
        { label: "", divider: true },
        { label: "Rotate 90° CW", action: props.onRotateRight, disabled: !props.imageLoaded },
        { label: "Rotate 90° CCW", action: props.onRotateLeft, disabled: !props.imageLoaded },
        { label: "Rotate 180°", action: props.onRotate180, disabled: !props.imageLoaded },
        { label: "", divider: true },
        { label: "Burn Calibration Scale Bar", action: props.onApplyScaleBar, disabled: !props.imageLoaded },
      ],
    },
    {
      label: "Layer",
      items: [
        { label: "New Layer", shortcut: "Ctrl+Shift+N", action: props.onAddLayer, disabled: !props.imageLoaded },
        { label: "Duplicate Active Layer", shortcut: "Ctrl+J", action: props.onDuplicateLayer, disabled: !props.imageLoaded },
        { label: "Delete Active Layer", action: props.onDeleteLayer, disabled: !props.imageLoaded || !props.canDeleteLayer },
        { label: "", divider: true },
        { label: "Merge Down", shortcut: "Ctrl+E", action: props.onMergeDown, disabled: !props.imageLoaded || !props.canMergeDown },
        { label: "Flatten All Visible Layers", action: props.onFlattenImage, disabled: !props.imageLoaded },
        { label: "Apply Tone Adjustments to Layer", action: props.onBakeAdjustments, disabled: !props.imageLoaded },
      ],
    },
    {
      label: "Select",
      items: [
        { label: "Select All", shortcut: "Ctrl+A", action: props.onSelectAll, disabled: !props.imageLoaded },
        { label: "Deselect", shortcut: "Ctrl+D", action: props.onDeselect, disabled: !props.hasSelection },
      ],
    },
    {
      label: "Filter",
      items: [
        { label: "Gaussian Blur", action: props.onFilterBlur, disabled: !props.imageLoaded },
        { label: "Unsharp Mask (Sharpen)", action: props.onFilterSharpen, disabled: !props.imageLoaded },
        { label: "Find Edges (Sobel)", action: props.onFilterEdge, disabled: !props.imageLoaded },
        { label: "Median Denoise", action: props.onFilterMedian, disabled: !props.imageLoaded },
        { label: "", divider: true },
        { label: "Convert Layer to Grayscale", action: props.onFilterGrayscale, disabled: !props.imageLoaded },
        { label: "Invert Layer Colors", action: props.onFilterInvert, disabled: !props.imageLoaded },
      ],
    },
    {
      label: "Analysis",
      items: [
        { label: "Stain Deconvolution (Active Preset)", action: props.onAnalysisStainFull, disabled: !props.imageLoaded },
        { label: "Send ROIs & Cell Counts to Manager", action: props.onSendToRoiManager, disabled: !props.imageLoaded },
        { label: "", divider: true },
        { label: "Calibrate Scale (µm/px)...", action: props.onCalibrateUmPerPx, disabled: !props.imageLoaded },
      ],
    },
    {
      label: "View",
      items: [
        { label: "Zoom In", shortcut: "+", action: props.onZoomIn },
        { label: "Zoom Out", shortcut: "-", action: props.onZoomOut },
        { label: "Fit on Screen", action: props.onZoomFit },
        { label: "Zoom 100%", action: props.onZoom100 },
        { label: "", divider: true },
        { label: `${props.showRulers ? "✓ " : "  "}Rulers`, action: props.onToggleRulers },
        { label: `${props.showGrid ? "✓ " : "  "}Grid`, action: props.onToggleGrid },
        { label: `${props.showStatusBar ? "✓ " : "  "}Status Bar`, action: props.onToggleStatusBar },
      ],
    },
  ];

  return (
    <div ref={menuRef} className="ed-topbar bg-[#0B1220] border-b border-white/[0.07]">
      <div className="flex items-center">
        {menus.map((menu) => (
          <div key={menu.label} className="relative">
            <button
              onClick={() => setOpenMenu(openMenu === menu.label ? null : menu.label)}
              onMouseEnter={() => openMenu && setOpenMenu(menu.label)}
              className={`px-3 py-1 text-xs font-medium rounded transition-colors ${openMenu === menu.label
                ? "bg-white/[0.08] text-[#32D5E8]"
                : "text-[#8998AE] hover:text-[#E8EEF8] hover:bg-white/[0.04]"
                }`}
            >
              {menu.label}
            </button>

            {openMenu === menu.label && (
              <div className="absolute top-full left-0 mt-1 min-w-[230px] py-1.5 rounded-xl bg-[#151F30]/95 backdrop-blur-2xl border border-white/[0.08] shadow-[0_16px_36px_rgba(0,0,0,0.6)] z-50 animate-fade-in">
                {menu.items.map((item, i) =>
                  item.divider ? (
                    <div key={i} className="h-px bg-white/[0.07] my-1 mx-2" />
                  ) : (
                    <button
                      key={i}
                      onClick={() => {
                        item.action?.();
                        setOpenMenu(null);
                      }}
                      disabled={item.disabled}
                      className="w-full flex items-center justify-between px-3.5 py-1.5 text-xs text-[#E8EEF8]/90 hover:bg-[#32D5E8]/10 hover:text-[#32D5E8] disabled:opacity-25 disabled:cursor-not-allowed transition-colors"
                    >
                      <span>{item.label}</span>
                      {item.shortcut && <span className="text-[#8998AE] ml-4 font-mono text-[10px]">{item.shortcut}</span>}
                    </button>
                  )
                )}
              </div>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
