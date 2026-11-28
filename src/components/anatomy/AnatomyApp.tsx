import { useEffect, useMemo, useRef, useState } from "react";
import gsap from "gsap";
import {
  ArrowRight,
  BookOpen,
  Bookmark,
  BrainCircuit,
  ChevronDown,
  CircleHelp,
  Compass,
  FileText,
  Heart,
  LibraryBig,
  Microscope,
  NotebookPen,
  Play,
  Search,
  Share2,
  Sparkles,
  Stethoscope,
  X,
} from "lucide-react";
import { OrganViewer } from "./OrganViewer";
import { organById, organs, categories, type Organ, type OrganId, type CategoryId } from "../../lib/anatomy/anatomy-data";

type Modal = "lesson" | "quiz" | "animation" | "system" | "notes" | "profile" | null;
type NavSection = "explore" | "systems" | "lessons" | "library" | "notes";

function OrganArt({
  organ,
  asset,
  alt,
  size,
}: {
  organ: Organ;
  asset: "thumb" | "organ" | "microscopic" | "compare" | "location";
  alt: string;
  size?: number;
}) {
  if (!organ.illustrated) {
    const labelling = alt ? { role: "img", "aria-label": alt } : { "aria-hidden": true };
    return (
      <span className="anat-art-fallback" style={{ "--art-accent": organ.accent } as React.CSSProperties} {...labelling}>
        {organ.icon}
      </span>
    );
  }
  return (
    <img
      key={`${organ.id}-${asset}`}
      src={`/anatomy/${organ.id}/${asset}.webp`}
      alt={alt}
      width={size}
      height={size}
      loading={asset === "thumb" ? "eager" : "lazy"}
      decoding="async"
    />
  );
}

export function AnatomyApp() {
  const [organId, setOrganId] = useState<OrganId>("heart");
  const [autoRotate, setAutoRotate] = useState(true);
  const [compare, setCompare] = useState(false);
  const [modal, setModal] = useState<Modal>(null);
  const [query, setQuery] = useState("");
  const [mobileLibrary, setMobileLibrary] = useState(false);
  const [expandedCategories, setExpandedCategories] = useState<Set<CategoryId>>(new Set(["cardiovascular"]));
  const [activeNav, setActiveNav] = useState<NavSection>("explore");
  const [savedOnly, setSavedOnly] = useState(false);
  const [bookmarkedIds, setBookmarkedIds] = useState<Set<OrganId>>(() => {
    try {
      const raw = localStorage.getItem("tissueai_anatomy_bookmarks");
      return raw ? new Set(JSON.parse(raw) as OrganId[]) : new Set<OrganId>(["heart", "brain"]);
    } catch {
      return new Set<OrganId>(["heart", "brain"]);
    }
  });
  const [organNotes, setOrganNotes] = useState<Record<string, string>>(() => {
    try {
      const raw = localStorage.getItem("tissueai_anatomy_notes");
      return raw ? JSON.parse(raw) : {};
    } catch {
      return {};
    }
  });
  const [quizScore, setQuizScore] = useState<{ answered: number; correct: number }>(() => {
    try {
      const raw = localStorage.getItem("tissueai_anatomy_quiz_score");
      return raw ? JSON.parse(raw) : { answered: 0, correct: 0 };
    } catch {
      return { answered: 0, correct: 0 };
    }
  });
  const contentRef = useRef<HTMLDivElement>(null);
  const libraryRef = useRef<HTMLElement>(null);
  const prefetched = useRef(new Set<OrganId>());
  const organ = organById[organId];
  const reference = organById[organId === "heart" ? "brain" : "heart"];
  const filteredOrgans = useMemo(
    () =>
      organs.filter((item) => {
        if (savedOnly && !bookmarkedIds.has(item.id)) return false;
        return `${item.name} ${item.system} ${item.tissue}`.toLowerCase().includes(query.toLowerCase());
      }),
    [query, savedOnly, bookmarkedIds],
  );

  const toggleBookmark = (id: OrganId) => {
    setBookmarkedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      try {
        localStorage.setItem("tissueai_anatomy_bookmarks", JSON.stringify(Array.from(next)));
      } catch {}
      return next;
    });
  };

  const saveOrganNote = (id: OrganId, text: string) => {
    setOrganNotes((prev) => {
      const next = { ...prev, [id]: text };
      try {
        localStorage.setItem("tissueai_anatomy_notes", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const recordQuizAttempt = (isCorrect: boolean) => {
    setQuizScore((prev) => {
      const next = { answered: prev.answered + 1, correct: prev.correct + (isCorrect ? 1 : 0) };
      try {
        localStorage.setItem("tissueai_anatomy_quiz_score", JSON.stringify(next));
      } catch {}
      return next;
    });
  };

  const groupedOrgans = useMemo(() => {
    const groups: { category: typeof categories[number]; organs: Organ[] }[] = [];
    for (const cat of categories) {
      const catOrgans = filteredOrgans.filter((o) => o.categoryId === cat.id);
      if (catOrgans.length > 0) {
        groups.push({ category: cat, organs: catOrgans });
      }
    }
    return groups;
  }, [filteredOrgans]);

  const toggleCategory = (id: CategoryId) => {
    setExpandedCategories((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  useEffect(() => {
    if (!contentRef.current) return;
    gsap.fromTo(contentRef.current.querySelectorAll("[data-reveal]"),
      { opacity: 0, y: 8 },
      { opacity: 1, y: 0, duration: 0.48, stagger: 0.035, ease: "power2.out", overwrite: true },
    );
  }, [organId]);

  const selectOrgan = (id: OrganId) => {
    if (organById[id].illustrated) {
      ["organ", "microscopic", "compare", "location"].forEach((asset) => {
        const image = new Image();
        image.src = `/anatomy/${id}/${asset}.webp`;
      });
    }
    setOrganId(id);
    setMobileLibrary(false);
    setCompare(false);
  };

  const prefetchOrgan = (id: OrganId) => {
    if (id === organId || prefetched.current.has(id)) return;
    prefetched.current.add(id);
    void fetch(organById[id].model, { priority: "low" } as RequestInit).catch(() => {});
  };

  return (
    <main className="anat-app-shell">
      <header className="anat-topbar">
        <button className="anat-brand" type="button" onClick={() => selectOrgan("heart")} aria-label="Anatomy home">
          <strong>Anatomy Atelier<sup>✦</sup></strong>
          <em>Learn anatomy like an artist</em>
        </button>
        <nav className="anat-main-nav" aria-label="Primary navigation">
          <button
            type="button"
            className={activeNav === "explore" ? "active" : ""}
            onClick={() => {
              setActiveNav("explore");
              setSavedOnly(false);
              setQuery("");
            }}
          >
            <Compass size={17} /> <span>Explore</span>
          </button>
          <button
            type="button"
            className={activeNav === "systems" || modal === "system" ? "active" : ""}
            onClick={() => {
              setActiveNav("systems");
              setExpandedCategories(new Set(categories.map((c) => c.id)));
              setModal("system");
            }}
          >
            <BrainCircuit size={17} /> <span>Systems</span>
          </button>
          <button
            type="button"
            className={activeNav === "lessons" || modal === "lesson" ? "active" : ""}
            onClick={() => {
              setActiveNav("lessons");
              setModal("lesson");
            }}
          >
            <BookOpen size={17} /> <span>Lessons</span>
          </button>
          <button
            type="button"
            className={activeNav === "library" ? "active" : ""}
            onClick={() => {
              setActiveNav("library");
              setSavedOnly(false);
              setExpandedCategories(new Set(categories.map((c) => c.id)));
              setMobileLibrary(true);
              libraryRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }}
          >
            <LibraryBig size={17} /> <span>Library</span>
          </button>
          <button
            type="button"
            className={activeNav === "notes" || modal === "notes" ? "active" : ""}
            onClick={() => {
              setActiveNav("notes");
              setModal("notes");
            }}
          >
            <NotebookPen size={17} /> <span>Notes</span>
          </button>
        </nav>
        <label className="anat-search-box">
          <Search size={17} />
          <input value={query} onChange={(event) => setQuery(event.target.value)} placeholder="Search organs, topics…" />
        </label>
        <button
          type="button"
          className="anat-profile"
          onClick={() => setModal("profile")}
          aria-label="Open learner profile"
          title="Study Progress & Saved Organs"
        >
          <span>{quizScore.answered > 0 ? `${quizScore.correct}/${quizScore.answered}` : "MA"}</span>
          <ChevronDown size={15} />
        </button>
        <button className="anat-mobile-library-trigger" onClick={() => setMobileLibrary(true)} aria-label="Open organ library"><LibraryBig size={20} /></button>
      </header>

      <div className="anat-workspace">
        <aside ref={libraryRef} className={`anat-organ-library ${mobileLibrary ? "open" : ""}`}>
          <div className="anat-panel-heading">
            <span>{savedOnly ? `Saved organs (${bookmarkedIds.size})` : "Organ library"}</span>
            <button aria-label="Close library" className="anat-mobile-close" onClick={() => setMobileLibrary(false)}><X size={17} /></button>
            <button
              type="button"
              aria-label="Saved organs"
              title={savedOnly ? "Show all organs" : "Filter saved / bookmarked organs"}
              onClick={() => {
                setSavedOnly((v) => !v);
                setExpandedCategories(new Set(categories.map((c) => c.id)));
              }}
              className={savedOnly ? "anat-bookmark-active" : ""}
            >
              <Bookmark size={17} fill={savedOnly ? "currentColor" : "none"} />
            </button>
          </div>
          <div className="anat-organ-list">
            {groupedOrgans.map(({ category, organs: catOrgans }) => (
              <div key={category.id} className="anat-category-group">
                <button
                  type="button"
                  className={`anat-category-header ${expandedCategories.has(category.id) ? "expanded" : ""}`}
                  onClick={() => toggleCategory(category.id)}
                  style={{ "--cat-color": category.color } as React.CSSProperties}
                >
                  <span className="anat-category-icon">{category.icon}</span>
                  <span className="anat-category-label">{category.label}</span>
                  <span className="anat-category-count">{catOrgans.length}</span>
                  <ChevronDown size={14} className="anat-category-chevron" />
                </button>
                {expandedCategories.has(category.id) && (
                  <div className="anat-category-items">
                    {catOrgans.map((item) => (
                      <button
                        type="button"
                        key={item.id}
                        className={`anat-organ-item ${organId === item.id ? "active" : ""}`}
                        onClick={() => selectOrgan(item.id)}
                        onPointerEnter={() => prefetchOrgan(item.id)}
                        onFocus={() => prefetchOrgan(item.id)}
                        style={{ "--item-accent": item.accent } as React.CSSProperties}
                      >
                        <span className="anat-organ-glyph">
                          <OrganArt organ={item} asset="thumb" alt={`${item.name} thumbnail`} size={47} />
                        </span>
                        <span><b>{item.name}</b><small>{item.system}</small></span>
                        {organId === item.id && <Heart className="anat-favorite" size={14} fill="currentColor" />}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
          <button className="anat-view-all" onClick={() => setQuery("")}>View all organs <ArrowRight size={14} /></button>
          <blockquote>
            <Sparkles size={18} />
            <p>Learning is<br />an act of curiosity.</p>
            <em>Keep exploring!</em>
          </blockquote>
        </aside>

        <OrganViewer
          organ={organ}
          autoRotate={autoRotate}
          onAutoRotate={setAutoRotate}
          compare={compare}
          onCompare={() => setCompare(!compare)}
        />

        <aside className="anat-info-panel" ref={contentRef}>
          <div className="anat-info-kicker" data-reveal style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Heart size={13} fill="currentColor" /> The {organ.name}
            </span>
            <button
              type="button"
              onClick={() => toggleBookmark(organ.id)}
              title={bookmarkedIds.has(organ.id) ? "Remove bookmark" : "Bookmark this organ"}
              style={{ border: 0, background: "transparent", cursor: "pointer", color: bookmarkedIds.has(organ.id) ? "var(--anat-coral)" : "var(--anat-muted)" }}
            >
              <Bookmark size={14} fill={bookmarkedIds.has(organ.id) ? "currentColor" : "none"} />
            </button>
          </div>
          <div className="anat-info-title-row" data-reveal>
            <div><h1>{organ.name}</h1><em>{organ.poetic}</em></div>
            <span className="anat-specimen-stamp">
              <OrganArt organ={organ} asset="organ" alt={`${organ.name} anatomical illustration`} size={92} />
            </span>
          </div>
          <p className="anat-description" data-reveal>{organ.description}</p>
          <div className="anat-rule" />
          <h2 data-reveal>Key facts</h2>
          <dl className="anat-key-facts">
            <div data-reveal><dt><span>◇</span> Size</dt><dd>{organ.size}</dd></div>
            <div data-reveal><dt><span>♙</span> Weight</dt><dd>{organ.weight}</dd></div>
            <div data-reveal><dt><span>⌁</span> Daily</dt><dd>{organ.dailyFact}</dd></div>
            <div data-reveal><dt><span>⌖</span> Location</dt><dd>{organ.location}</dd></div>
            <div data-reveal><dt><span>❋</span> Blood supply</dt><dd>{organ.bloodSupply}</dd></div>
            <div data-reveal><dt><span>◈</span> Function</dt><dd>{organ.function}</dd></div>
          </dl>
          <div className="anat-medical-note" data-reveal><Stethoscope size={16} /><p><b>Medical importance</b>{organ.medical}</p></div>
          <div className="anat-fun-note" data-reveal><Sparkles size={15} /><p><b>Did you know</b>{organ.funFact}</p></div>
          <button className="anat-lesson-button" data-reveal onClick={() => setModal("lesson")}>View lesson <ArrowRight size={16} /></button>
          <div className="anat-action-grid" data-reveal>
            <button onClick={() => setModal("animation")}><Play size={15} /> Animate</button>
            <button onClick={() => setModal("quiz")}><CircleHelp size={15} /> Quiz</button>
            <button onClick={() => setCompare(!compare)} className={compare ? "active" : ""}><Share2 size={15} /> Compare</button>
          </div>
        </aside>
      </div>

      {compare && (
        <section className="anat-compare-strip" aria-label="Organ comparison">
          <div className="anat-compare-organ"><OrganArt organ={organ} asset="thumb" alt="" /><span>Comparing</span><strong>{organ.name}</strong><small>{organ.system}</small></div>
          <b>vs.</b>
          <div className="anat-compare-organ"><OrganArt organ={reference} asset="thumb" alt="" /><span>Reference</span><strong>{reference.name}</strong><small>{reference.system}</small></div>
          <dl><div><dt>Primary role</dt><dd>{organ.function}</dd></div><div><dt>Scale</dt><dd>{organ.size}</dd></div></dl>
          <button onClick={() => setCompare(false)} aria-label="Close comparison"><X size={16} /></button>
        </section>
      )}

      <section className="anat-learning-cards" aria-label={`${organ.name} learning resources`}>
        <article className="anat-curiosity-card">
          <span>✿</span><p>Learning is<br />an act of curiosity.</p><em>Keep exploring!</em>
        </article>
        <article>
          <header><div><em>Microscopic view</em><h3>{organ.tissue}</h3></div><Microscope size={17} /></header>
          <div className="anat-microscope-visual anat-organ-card-image"><OrganArt organ={organ} asset="microscopic" alt={`${organ.name} microscopic tissue view`} /></div>
          <button onClick={() => setModal("lesson")}>Explore tissue <ArrowRight size={14} /></button>
        </article>
        <article>
          <header><div><em>Compare organs</em><h3>{organ.comparison}</h3></div><Share2 size={17} /></header>
          <div className="anat-comparison-visual anat-organ-card-image"><OrganArt organ={organ} asset="compare" alt={`${organ.comparison} anatomical comparison`} /></div>
          <button onClick={() => setCompare(true)}>Open comparison <ArrowRight size={14} /></button>
        </article>
        <article>
          <header><div><em>Function animation</em><h3>{organ.function}</h3></div><Play size={17} /></header>
          <button
            type="button"
            className="anat-function-visual anat-organ-card-image"
            onClick={() => setModal("animation")}
            aria-label={`Play the ${organ.name.toLowerCase()} function animation`}
          >
            <OrganArt organ={organ} asset="organ" alt="" />
            <i className="anat-function-pulse" />
            <span className="anat-play-badge"><Play size={18} fill="currentColor" /></span>
          </button>
          <button onClick={() => setModal("animation")}>Play animation <ArrowRight size={14} /></button>
        </article>
        <article>
          <header><div><em>Clinical notes</em><h3>Common conditions</h3></div><FileText size={17} /></header>
          <ul>{organ.conditions.map((condition) => <li key={condition}>{condition}</li>)}</ul>
          <button onClick={() => setModal("lesson")}>See all <ArrowRight size={14} /></button>
        </article>
        <article className="anat-system-card">
          <header><div><em>Where it works</em><h3>{organ.system}</h3></div><BrainCircuit size={17} /></header>
          <button
            type="button"
            className="anat-system-visual anat-organ-card-image"
            onClick={() => setModal("system")}
            aria-label={`See where the ${organ.name.toLowerCase()} sits in the body`}
          >
            <OrganArt organ={organ} asset="location" alt="" />
          </button>
          <button onClick={() => setModal("system")}>See the system <ArrowRight size={14} /></button>
        </article>
      </section>

      {modal && (
        <LearningModal
          type={modal}
          organ={organ}
          noteValue={organNotes[organ.id] ?? ""}
          onSaveNote={(txt) => saveOrganNote(organ.id, txt)}
          bookmarkedIds={bookmarkedIds}
          onSelectOrgan={(id) => {
            selectOrgan(id);
            setModal(null);
          }}
          quizScore={quizScore}
          onQuizAnswer={recordQuizAttempt}
          onResetScore={() => {
            const reset = { answered: 0, correct: 0 };
            setQuizScore(reset);
            try {
              localStorage.setItem("tissueai_anatomy_quiz_score", JSON.stringify(reset));
            } catch {}
          }}
          onClose={() => setModal(null)}
        />
      )}
      {mobileLibrary && <button className="anat-drawer-backdrop" aria-label="Close library" onClick={() => setMobileLibrary(false)} />}
    </main>
  );
}

const MODAL_ICON: Record<Exclude<Modal, null>, string> = {
  quiz: "?",
  animation: "▶",
  system: "⌖",
  lesson: "✦",
  notes: "✎",
  profile: "★",
};

function LearningModal({
  type,
  organ,
  noteValue,
  onSaveNote,
  bookmarkedIds,
  onSelectOrgan,
  quizScore,
  onQuizAnswer,
  onResetScore,
  onClose,
}: {
  type: Exclude<Modal, null>;
  organ: Organ;
  noteValue: string;
  onSaveNote: (text: string) => void;
  bookmarkedIds: Set<OrganId>;
  onSelectOrgan: (id: OrganId) => void;
  quizScore: { answered: number; correct: number };
  onQuizAnswer: (isCorrect: boolean) => void;
  onResetScore: () => void;
  onClose: () => void;
}) {
  const organName = organ.name;
  const [selectedChoice, setSelectedChoice] = useState<number | null>(null);
  const [questionIndex, setQuestionIndex] = useState(0);

  const quizQuestions = useMemo(() => {
    const others = organs.filter((o) => o.id !== organ.id);
    const d1 = others[organ.name.length % others.length];
    const d2 = others[(organ.name.length * 3 + 2) % others.length];
    return [
      {
        prompt: `What is the primary physiological function of the ${organ.name.toLowerCase()}?`,
        options: [
          { text: organ.function, correct: true },
          { text: d1.function, correct: false },
          { text: d2.function, correct: false },
        ],
        explanation: `${organ.name} (${organ.scientificName}) serves: ${organ.function}.`,
      },
      {
        prompt: `Which histological tissue characterizes the ${organ.name.toLowerCase()}?`,
        options: [
          { text: d1.tissue, correct: false },
          { text: organ.tissue, correct: true },
          { text: d2.tissue, correct: false },
        ],
        explanation: `Key histology: ${organ.tissue}. Medical note: ${organ.medical}`,
      },
    ];
  }, [organ]);

  const currentQ = quizQuestions[questionIndex % quizQuestions.length];
  const title =
    type === "quiz" ? `${organName} quick quiz`
    : type === "animation" ? `${organName} in motion`
    : type === "system" ? `${organName} in the body`
    : type === "notes" ? `${organName} study notes`
    : type === "profile" ? "Learner study progress"
    : `Inside the ${organName.toLowerCase()}`;
  return (
    <div className="anat-modal-backdrop" role="presentation" onMouseDown={onClose}>
      <section
        className={`anat-learning-modal ${type === "system" || type === "notes" ? "wide" : ""}`}
        role="dialog"
        aria-modal="true"
        aria-labelledby="anat-modal-title"
        onMouseDown={(event) => event.stopPropagation()}
      >
        <button className="anat-modal-close" onClick={onClose} aria-label="Close"><X size={18} /></button>
        <span className="anat-modal-icon">{MODAL_ICON[type]}</span>
        <em>{type === "profile" ? "Portfolio" : "Guided discovery"}</em>
        <h2 id="anat-modal-title">{title}</h2>
        {type === "quiz" ? (
          <div className="anat-quiz-options">
            <p>{currentQ.prompt}</p>
            {currentQ.options.map((opt, idx) => {
              const chosen = selectedChoice === idx;
              const reveal = selectedChoice !== null;
              const stateClass = reveal
                ? opt.correct
                  ? "anat-quiz-correct"
                  : chosen
                  ? "anat-quiz-wrong"
                  : ""
                : "";
              return (
                <button
                  key={idx}
                  type="button"
                  className={stateClass}
                  disabled={selectedChoice !== null}
                  onClick={() => {
                    setSelectedChoice(idx);
                    onQuizAnswer(opt.correct);
                  }}
                >
                  {opt.text}
                </button>
              );
            })}
            {selectedChoice !== null && (
              <div className="anat-quiz-feedback">
                <strong>
                  {currentQ.options[selectedChoice]?.correct ? "✓ Correct!" : "✗ Not quite"}
                </strong>
                <p style={{ marginTop: 4, fontSize: 13 }}>{currentQ.explanation}</p>
                <div style={{ display: "flex", gap: 8, marginTop: 12 }}>
                  <button
                    type="button"
                    className="anat-lesson-button"
                    style={{ marginTop: 0, flex: 1 }}
                    onClick={() => {
                      setSelectedChoice(null);
                      setQuestionIndex((i) => i + 1);
                    }}
                  >
                    Next question <ArrowRight size={15} />
                  </button>
                  <button type="button" onClick={onClose} style={{ minWidth: 90 }}>
                    Done
                  </button>
                </div>
              </div>
            )}
          </div>
        ) : type === "notes" ? (
          <div className="anat-notes-modal">
            <div className="anat-medical-note" style={{ textAlign: "left", marginBottom: 12 }}>
              <Stethoscope size={16} />
              <p><b>Clinical & histological summary</b>{organ.medical} Histological tissue: {organ.tissue}.</p>
            </div>
            <label style={{ display: "block", textAlign: "left", fontSize: 12, marginBottom: 6, color: "var(--anat-muted)" }}>
              Personal study note for {organ.name} (auto-saved):
            </label>
            <textarea
              className="anat-notes-textarea"
              rows={5}
              value={noteValue}
              onChange={(e) => onSaveNote(e.target.value)}
              placeholder={`Write pathology highlights, stain characteristics, or mnemonic for ${organ.name}...`}
            />
            <button className="anat-lesson-button" onClick={onClose}>Done <ArrowRight size={16} /></button>
          </div>
        ) : type === "profile" ? (
          <div className="anat-profile-modal">
            <dl className="anat-modal-facts" style={{ marginBottom: 16 }}>
              <div><dt>Quizzes</dt><dd>{quizScore.answered} answered</dd></div>
              <div><dt>Accuracy</dt><dd>{quizScore.answered > 0 ? Math.round((quizScore.correct / quizScore.answered) * 100) : 0}%</dd></div>
              <div><dt>Bookmarks</dt><dd>{bookmarkedIds.size} organs</dd></div>
            </dl>
            <p style={{ fontSize: 13, marginBottom: 10 }}>Bookmarked organs:</p>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "center", marginBottom: 16 }}>
              {Array.from(bookmarkedIds).map((id) => {
                const item = organById[id];
                if (!item) return null;
                return (
                  <button
                    key={id}
                    type="button"
                    onClick={() => onSelectOrgan(id)}
                    style={{
                      padding: "6px 12px",
                      borderRadius: 999,
                      border: "1px solid var(--anat-line)",
                      background: "var(--anat-quiz-btn-bg)",
                      color: "var(--anat-ink)",
                      cursor: "pointer",
                      fontSize: 12,
                    }}
                  >
                    {item.icon} {item.name}
                  </button>
                );
              })}
            </div>
            {quizScore.answered > 0 && (
              <button
                type="button"
                onClick={onResetScore}
                style={{
                  marginBottom: 8,
                  border: 0,
                  background: "transparent",
                  color: "var(--anat-muted)",
                  cursor: "pointer",
                  fontSize: 12,
                  textDecoration: "underline",
                }}
              >
                Reset quiz stats
              </button>
            )}
            <button className="anat-lesson-button" onClick={onClose}>Back to atlas <ArrowRight size={16} /></button>
          </div>
        ) : type === "system" ? (
          <>
            <p>{organ.location}. Trace how the {organName.toLowerCase()} connects to the rest of the body.</p>
            <figure className="anat-modal-figure">
              <OrganArt organ={organ} asset="location" alt={`${organName} shown in place within the ${organ.system.toLowerCase()}`} />
            </figure>
            <dl className="anat-modal-facts">
              <div><dt>System</dt><dd>{organ.system}</dd></div>
              <div><dt>Primary role</dt><dd>{organ.function}</dd></div>
              <div><dt>Blood supply</dt><dd>{organ.bloodSupply}</dd></div>
            </dl>
            <button className="anat-lesson-button" onClick={onClose}>Continue exploring <ArrowRight size={16} /></button>
          </>
        ) : (
          <>
            <p>Follow the highlighted structures, rotate the specimen, and connect form with function. This short study moment is designed to build a durable mental model.</p>
            <div className={`anat-modal-demo ${type === "animation" ? "moving" : ""}`}><OrganArt organ={organ} asset="organ" alt={`${organName} illustration`} /></div>
            <button className="anat-lesson-button" onClick={onClose}>Continue exploring <ArrowRight size={16} /></button>
          </>
        )}
      </section>
    </div>
  );
}
