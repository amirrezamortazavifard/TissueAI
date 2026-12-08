import type { Organ, OrganId } from "./anatomy-data";

export interface OrganPathologyProfile {
  specialty: string;
  normalHistology: string;
  keyStains: string[];
  ihcPanels: string[];
  grossSampling: string;
  diagnosticEntities: string[];
  recommendedWorkflow: "Segmentation" | "Detection" | "Color Analysis" | "Trainable AI";
  knowledgeQuery: string;
  specialtyKeywords: string[];
}

export const ORGAN_PATHOLOGY_PROFILES: Record<OrganId, OrganPathologyProfile> = {
  heart: {
    specialty: "Cardiovascular Pathology",
    normalHistology:
      "Branched striated cardiomyocytes with centrally located nuclei, intercalated discs, lipofuscin perinuclear granules, and sparse endomysial collagen.",
    keyStains: ["H&E", "Masson Trichrome (fibrosis)", "Movat Pentachrome", "Congo Red (amyloid)"],
    ihcPanels: ["Desmin", "Cardiac Troponin I", "CD3 / CD68 (myocarditis)", "C4d (rejection)"],
    grossSampling:
      "Bread-loaf ventricles at 1 cm intervals from apex to mid-level; sample anterior, lateral, posterior LV walls, septum, RV, valves, and coronary ostia.",
    diagnosticEntities: [
      "Ischemic myocardial infarction & fibrosis",
      "Dallas-criteria lymphocytic myocarditis",
      "Hypertrophic / dilated cardiomyopathy",
      "ATTR / AL cardiac amyloidosis",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "cardiac pathology myocarditis fibrosis",
    specialtyKeywords: ["cardiac", "heart", "myocard", "valve", "vascular", "cardiovascular"],
  },
  heart_left: {
    specialty: "Cardiovascular Pathology",
    normalHistology:
      "High-pressure left ventricular myocardium (12–15 mm thickness) with helical myofiber sheets, mitral chordae tendineae collagen core, and aortic root elastic lamellae.",
    keyStains: ["H&E", "Masson Trichrome", "Verhoeff-Van Gieson (elastic)"],
    ihcPanels: ["CD31", "ERG", "SMA", "CD68"],
    grossSampling:
      "Measure LV wall & septal thickness away from papillary muscles; sample mitral leaflets, free edge chordae, and papillary muscle tips.",
    diagnosticEntities: [
      "Myxomatous mitral valve degeneration",
      "Subendocardial ischemia & contraction band necrosis",
      "Endocarditis vegetations",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "left ventricle mitral valve pathology",
    specialtyKeywords: ["left ventricle", "mitral", "aortic", "cardiac"],
  },
  brain: {
    specialty: "Neuropathology",
    normalHistology:
      "Six-layered neocortical gray matter with pyramidal neurons, astrocytes, oligodendrocytes ('fried-egg' fixation artifact), microglia, and myelinated white matter axons.",
    keyStains: ["H&E", "Luxol Fast Blue (myelin)", "Bielschowsky silver", "Reticulin"],
    ihcPanels: ["GFAP", "OLIG2", "IDH1 R132H", "ATRX", "Ki-67 (MIB-1)", "Synaptophysin"],
    grossSampling:
      "Coronal sections at 1 cm thickness after formalin fixation; submit representative cortex, hippocampus, basal ganglia, thalamus, cerebellum, and brainstem.",
    diagnosticEntities: [
      "Diffuse astrocytoma / IDH-wildtype glioblastoma",
      "Oligodendroglioma (1p/19q codeleted)",
      "Meningioma & CNS metastases",
      "Tauopathies & Lewy body neurodegeneration",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "CNS WHO glioma neuropathology IDH1 GFAP",
    specialtyKeywords: ["brain", "neuro", "cortex", "glioma", "cns", "cereb"],
  },
  brain_scan: {
    specialty: "Neuropathology & Stereotactic",
    normalHistology:
      "Corticomedullary junction demarcating neuronal soma/neuropil (gray matter) from tract-organized myelinated axons (white matter) and ependymal-lined CSF ventricles.",
    keyStains: ["H&E", "Luxol Fast Blue / PAS", "Cono Red"],
    ihcPanels: ["GFAP", "Neurofilament", "MBP", "CD68 (macrophages)"],
    grossSampling:
      "Correlate stereotactic biopsy tracks with ventricular landmarks and white-matter tracts; preserve frozen tissue for molecular sequencing.",
    diagnosticEntities: [
      "Demyelinating plaque vs glioma margin",
      "Ventriculitis & choroid plexus neoplasms",
      "Radiation necrosis vs tumor recurrence",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "neuropathology white matter demyelination",
    specialtyKeywords: ["brain_scan", "ventricle", "white matter", "neuro"],
  },
  limbic_system: {
    specialty: "Neuropathology",
    normalHistology:
      "Hippocampal CA1–CA4 pyramidal fields and dentate gyrus granule band; amygdala nuclear complexes; Papez circuit myelinated tracts.",
    keyStains: ["H&E / LFB", "Bielschowsky / Gallyas silver", "Thioflavin-S"],
    ihcPanels: ["Phospho-Tau (AT8)", "Beta-Amyloid", "TDP-43", "Alpha-Synuclein", "NeuN"],
    grossSampling:
      "Block coronal hippocampus at the level of the lateral geniculate body plus amygdala and anterior cingulate gyrus.",
    diagnosticEntities: [
      "Mesial temporal / hippocampal sclerosis",
      "Alzheimer neurofibrillary tangles (Braak staging)",
      "Limbic-predominant age-related TDP-43 encephalopathy (LATE)",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "hippocampus neurodegeneration tau amyloid",
    specialtyKeywords: ["hippocampus", "amygdala", "limbic", "neuro"],
  },
  lungs: {
    specialty: "Pulmonary & Thoracic Pathology",
    normalHistology:
      "Pseudostratified ciliated bronchial epithelium, submucosal seromucinous glands, and delicate alveolar septa lined by type I/II pneumocytes with alveolar macrophages.",
    keyStains: ["H&E", "Elastic Van Gieson (visceral pleura)", "GMS / PAS (fungi)", "AFB / Ziehl-Neelsen"],
    ihcPanels: ["TTF-1", "Napsin A", "p40 / p63", "PD-L1", "ALK / ROS1"],
    grossSampling:
      "Ink bronchial, vascular, and parenchymal staple lines; inflate lobe or section peripherally to assess visceral pleural invasion (EVG).",
    diagnosticEntities: [
      "Lung adenocarcinoma (lepidic, acinar, solid)",
      "Squamous cell & small cell carcinoma",
      "UIP / NSIP interstitial lung disease",
      "Granulomatous infection & organizing pneumonia",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "pulmonary lung adenocarcinoma TTF-1 CAP",
    specialtyKeywords: ["lung", "pulmonary", "thorac", "bronch", "pleura", "respirat"],
  },
  liver: {
    specialty: "Hepatobiliary Pathology",
    normalHistology:
      "Hexagonal hepatic lobules with portal triads (bile duct, hepatic artery, portal vein) and 1–2-cell-thick hepatocyte plates draining into centrilobular central veins.",
    keyStains: ["H&E", "Masson Trichrome", "Reticulin", "PAS-D (alpha-1-antitrypsin)", "Prussian Blue"],
    ihcPanels: ["HepPar-1", "Arginase-1", "Glypican-3", "Glutamine Synthetase", "CK7 / CK19"],
    grossSampling:
      "Ink parenchymal resection margin; sample tumor-to-capsule interface, background non-neoplastic liver, hilar vessels, and bile duct margin.",
    diagnosticEntities: [
      "Hepatocellular carcinoma (loss of reticulin framework)",
      "Intrahepatic cholangiocarcinoma",
      "MASLD / steatohepatitis & METAVIR fibrosis staging",
      "Metastatic adenocarcinoma",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "hepatic pathology reticulin cirrhosis HCC",
    specialtyKeywords: ["liver", "hepat", "biliary", "portal", "steatosis"],
  },
  kidneys: {
    specialty: "Nephropathology & GU",
    normalHistology:
      "Renal cortex housing glomeruli (capillary tufts, mesangium, Bowman capsule), proximal/distal convoluted tubules, and medulla containing Loops of Henle and collecting ducts.",
    keyStains: ["H&E", "PAS", "Jones Methenamine Silver (GBM)", "Masson Trichrome"],
    ihcPanels: ["PAX8", "CAIX", "CD10", "CK7 / AMACR", "IgG / IgA / C3 IF"],
    grossSampling:
      "Inspect renal vein, ureteral, and perinephric fat margins; submit sinus fat interface for pT3a staging and uninvolved cortex for medical renal check.",
    diagnosticEntities: [
      "Clear cell vs papillary vs chromophobe RCC",
      "Membranous & IgA nephropathy / FSGS",
      "Acute tubular injury & diabetic glomerulosclerosis",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "renal cell carcinoma glomerulus PAS Jones",
    specialtyKeywords: ["kidney", "renal", "nephro", "gu", "urology", "glomerul"],
  },
  eyeball: {
    specialty: "Ophthalmic Pathology",
    normalHistology:
      "Stratified avascular cornea, ciliary body smooth muscle, trabecular meshwork, laminated neurosensory retina atop RPE, and myelinated optic nerve behind lamina cribrosa.",
    keyStains: ["H&E", "PAS (Descemet membrane & Bruch membrane)", "Fontana-Masson"],
    ihcPanels: ["SOX10 / S100 / HMB45 / Melan-A", "BAP1", "PRAME", "RB1"],
    grossSampling:
      "Transilluminate globe for intraocular tumors before opening in pupil-optic nerve plane; submit optic nerve surgical margin separately.",
    diagnosticEntities: [
      "Uveal melanoma (spindle vs epithelioid)",
      "Retinoblastoma (Flexner-Wintersteiner rosettes)",
      "Pterygium & ocular surface squamous neoplasia",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "ophthalmic pathology uveal melanoma retina",
    specialtyKeywords: ["eye", "ocular", "retina", "optic", "cornea", "ophthalm"],
  },
  intestine: {
    specialty: "Gastrointestinal Pathology",
    normalHistology:
      "Villus-crypt architecture with absorptive enterocytes and Paneth cells in small bowel; straight test-tube goblet-rich crypts in colon without Paneth cells distally.",
    keyStains: ["H&E", "Mucicarmine / Alcian Blue", "PAS", "Congo Red"],
    ihcPanels: ["MLH1 / MSH2 / MSH6 / PMS2 (MMR)", "CDX2", "CK20", "CD117 / DOG1 (GIST)"],
    grossSampling:
      "Ink radial/mesenteric non-peritonealized margins; harvest ≥12 pericolic lymph nodes; map polyps and proximal/distal resection margins.",
    diagnosticEntities: [
      "Colorectal adenocarcinoma (MMR/MSI testing)",
      "Tubular / sessile serrated adenomas",
      "Inflammatory bowel disease vs infectious colitis",
      "Celiac sprue villous atrophy",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "colorectal CAP MMR adenocarcinoma crypt",
    specialtyKeywords: ["colon", "intestin", "bowel", "gi", "gastro", "duoden", "rect"],
  },
  pancreas: {
    specialty: "Pancreatobiliary Pathology",
    normalHistology:
      "Zymogen-rich basophilic acinar lobules (~98% mass) drained by intercalated ducts interspersed with vascularized endocrine Islets of Langerhans.",
    keyStains: ["H&E", "PAS", "Masson Trichrome"],
    ihcPanels: ["Synaptophysin / Chromogranin", "Insulin / Glucagon", "SMAD4 / DPC4", "MUC1 / MUC2"],
    grossSampling:
      "Orange-peel axial slicing after inking SMA, uncinate/retroperitoneal, posterior, pancreatic neck, and common bile duct margins.",
    diagnosticEntities: [
      "Pancreatic ductal adenocarcinoma (PDAC) & PanIN",
      "Intraductal papillary mucinous neoplasm (IPMN)",
      "Pancreatic neuroendocrine tumor (PanNET)",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "pancreas PDAC IPMN neuroendocrine",
    specialtyKeywords: ["pancrea", "islet", "duoden", "ampulla", "biliary"],
  },
  skin: {
    specialty: "Dermatopathology",
    normalHistology:
      "Orthokeratotic stratum corneum overlying stratified squamous epidermis (basal melanocytes, prickle spinous layer) and collagen/elastic-rich dermis with adnexa.",
    keyStains: ["H&E", "PAS (dermatophytes)", "Fontana-Masson (melanin)", "Colloidal Iron"],
    ihcPanels: ["SOX10", "Melan-A / PRAME", "p16", "BerEP4 (BCC)", "Ki-67"],
    grossSampling:
      "Ink peripheral and deep excision margins; bread-loaf perpendicular slices at 2–3 mm intervals noting shortest distance to edge.",
    diagnosticEntities: [
      "Cutaneous melanoma (Breslow depth & ulceration)",
      "Basal cell & squamous cell carcinoma",
      "Spongiotic, psoriasiform & interface dermatitis",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "dermatopathology melanoma Breslow BCC squamous",
    specialtyKeywords: ["skin", "derm", "melanoma", "epiderm", "cutan"],
  },
  stomach: {
    specialty: "Gastrointestinal Pathology",
    normalHistology:
      "Foveolar mucinous pits transitioning to coiled pyloric glands antrally or parietal (acid) + chief (zymogen) cells in the oxyntic corpus/fundus.",
    keyStains: ["H&E", "Giemsa / Warthin-Starry (H. pylori)", "Alcian Blue-PAS (intestinal metaplasia)"],
    ihcPanels: ["HER2 (gastric scoring)", "MMR panel", "Gastrin", "Chromogranin (ECL hyperplasia)"],
    grossSampling:
      "Open along greater curvature avoiding tumor if possible; sample proximal/distal margins, lesser/greater curvature nodes, and background antrum/corpus.",
    diagnosticEntities: [
      "Intestinal vs diffuse signet-ring gastric carcinoma",
      "H. pylori chronic active gastritis & MALT lymphoma",
      "Gastrointestinal stromal tumor (GIST)",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "gastric pathology HER2 H pylori signet ring",
    specialtyKeywords: ["stomach", "gastric", "antrum", "fundus", "gi"],
  },
  spleen: {
    specialty: "Hematopathology",
    normalHistology:
      "Fibroelastic trabeculae dividing white pulp (periarteriolar T-cell sheaths, B-cell follicles) from red pulp (splenic cords of Billroth & venous sinuses).",
    keyStains: ["H&E", "Reticulin", "Prussian Blue (iron)", "PAS"],
    ihcPanels: ["CD3", "CD20", "PAX5", "BCL2 / BCL6", "CD8 (littoral/sinus lining)", "Cyclin D1"],
    grossSampling:
      "Slice thinly (3–4 mm) parallel to hilum; collect fresh tissue for flow cytometry; fix well before histologic sectioning of hilar nodes and parenchyma.",
    diagnosticEntities: [
      "Splenic marginal zone & hairy cell leukemia",
      "Gamna-Gandy siderotic nodules",
      "Granulomatous disease & extramedullary hematopoiesis",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "splenic white pulp hematopathology lymphoma",
    specialtyKeywords: ["spleen", "splen", "heme", "hematopath", "lymph"],
  },
  ear: {
    specialty: "Head & Neck / Otologic Pathology",
    normalHistology:
      "Elastic cartilage & keratinizing squamous canal epithelium transitioning to pseudostratified middle-ear mucosa, auditory ossicles, and specialized hair-cell Organ of Corti.",
    keyStains: ["H&E", "PAS", "Silver/fungal stains"],
    ihcPanels: ["AE1/AE3", "p16 / p40", "S100", "Synaptophysin (paraganglioma / middle ear NET)"],
    grossSampling:
      "Orient external auditory canal and parotid/mastoid temporal bone resection margins; decalcify osseous components prior to microtomy.",
    diagnosticEntities: [
      "Cholesteatoma (keratin debris + squamous cyst)",
      "Jugulotympanic paraganglioma",
      "External ear squamous / basal cell carcinoma",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "otologic cholesteatoma head and neck pathology",
    specialtyKeywords: ["ear", "otolog", "cochlea", "vestib", "tympan"],
  },
  thyroid: {
    specialty: "Endocrine Pathology",
    normalHistology:
      "Thyroglobulin colloid-filled follicles lined by simple cuboidal follicular epithelium with scattered calcitonin-producing parafollicular C-cells.",
    keyStains: ["H&E", "Congo Red (medullary amyloid)"],
    ihcPanels: ["TTF-1", "PAX8", "Thyroglobulin", "HBME-1 / Galectin-3", "Calcitonin / CEA", "BRAF V600E"],
    grossSampling:
      "Ink thyroid capsule carefully; inspect entire tumor capsule interface to differentiate follicular adenoma from capsular/vascular invasion carcinoma.",
    diagnosticEntities: [
      "Papillary thyroid carcinoma (Orphan Annie nuclei, pseudoinclusions)",
      "Follicular adenoma vs minimally invasive carcinoma",
      "Medullary thyroid carcinoma & NIFTP",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "thyroid Bethesda papillary follicular pathology",
    specialtyKeywords: ["thyroid", "endocrin", "follicular", "parathyroid", "neck"],
  },
  diaphragm: {
    specialty: "Thoracic & Soft Tissue Pathology",
    normalHistology:
      "Radial skeletal muscle fibers inserting into dense collagenous central tendon, bounded superiorly by parietal pleura and inferiorly by peritoneum.",
    keyStains: ["H&E", "Masson Trichrome", "ATPase (muscle fiber typing - frozen)"],
    ihcPanels: ["Desmin", "Myogenin / MyoD1", "Calretinin / WT1 (mesothelial surface)"],
    grossSampling:
      "Examine pleural and peritoneal serosal surfaces for metastatic seeding or diaphragmatic endometriosis; assess full-thickness margin if resected en bloc.",
    diagnosticEntities: [
      "Diaphragmatic mesothelioma / peritoneal carcinomatosis",
      "Congenital hernia sac & fibroma",
      "Catamenial diaphragmatic endometriosis",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "diaphragm mesothelium skeletal muscle pathology",
    specialtyKeywords: ["diaphragm", "pleura", "periton", "muscle"],
  },
  spine: {
    specialty: "Bone & Soft Tissue Pathology",
    normalHistology:
      "Cortical lamellar osteons, trabecular bone housing trilineage hematopoietic marrow, and avascular intervertebral disc fibrocartilage + nucleus pulposus.",
    keyStains: ["H&E (post-decalcification)", "Reticulin", "Alcian Blue (chondroid/chordoid matrix)"],
    ihcPanels: ["Brachyury (chordoma)", "S100", "CD138 / Kappa / Lambda (plasmacytoma)", "Cytokeratin"],
    grossSampling:
      "Saw parasagittal planes after radiographic correlation; separate soft-tissue mass from mineralized vertebral cortex prior to EDTA/acid decalcification.",
    diagnosticEntities: [
      "Chordoma (physaliphorous cells, Brachyury+)",
      "Vertebral osteomyelitis / Pott disease",
      "Metastatic carcinoma & multiple myeloma",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "chordoma spine bone marrow pathology Brachyury",
    specialtyKeywords: ["spine", "vertebr", "disc", "bone", "marrow", "chordoma"],
  },
  skull: {
    specialty: "Bone & Craniofacial Pathology",
    normalHistology:
      "Intramembranous diploic trabecular bone sandwiched between inner and outer compact cortical tables covered by fibrovascular periosteum & dura.",
    keyStains: ["H&E", "Masson Trichrome", "Toluidine Blue"],
    ihcPanels: ["EMA / SSTR2A (meningioma invasion)", "CD1a / Langerin (LCH)", "SATB2 (osteosarcoma)"],
    grossSampling:
      "Correlate CT lytic/sclerotic borders; evaluate dural surface vs outer periosteal margins and submit soft-tissue extensions separately before decalcification.",
    diagnosticEntities: [
      "Intraosseous meningioma & hyperostosis",
      "Langerhans cell histiocytosis (eosinophilic granuloma)",
      "Fibrous dysplasia & osteoma",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "craniofacial bone pathology fibrous dysplasia LCH",
    specialtyKeywords: ["skull", "crani", "bone", "dura", "oste"],
  },
  femur: {
    specialty: "Bone & Orthopedic Pathology",
    normalHistology:
      "Haversian compact diaphyseal cortex, load-bearing proximal trabecular arcades, hyaline articular cartilage, and proximal hematopoietic red marrow.",
    keyStains: ["H&E", "Masson Trichrome", "Safranin-O (cartilage proteoglycan)"],
    ihcPanels: ["SATB2", "MDM2 / CDK4 (low-grade osteosarcoma)", "IDH1/2", "CD99 / NKX2.2 (Ewing)"],
    grossSampling:
      "Hemisect along longitudinal axis referencing radiograph; map necrosis percentage post-neoadjuvant chemo and sample marrow proximal/distal margins.",
    diagnosticEntities: [
      "Conventional osteosarcoma & chondrosarcoma",
      "Avascular osteonecrosis of femoral head",
      "Giant cell tumor of bone & prosthetic wear granuloma",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "femur osteosarcoma chondrosarcoma orthopedic bone",
    specialtyKeywords: ["femur", "bone", "orthop", "osteosarc", "chondro", "joint"],
  },
  humerus: {
    specialty: "Bone & Orthopedic Pathology",
    normalHistology:
      "Cylindrical Haversian cortical shaft expanding into trabecular proximal humeral head coated by smooth articular hyaline cartilage.",
    keyStains: ["H&E", "PAS", "Alcian Blue"],
    ihcPanels: ["H3.3 G34W (GCT)", "SATB2", "S100", "CD68"],
    grossSampling:
      "Assess medullary cavity extension vs epiphyseal growth plate or articular surface; take marrow scrape margin before decalcification.",
    diagnosticEntities: [
      "Unicameral simple bone cyst / aneurysmal bone cyst",
      "Chondroblastoma & chondrosarcoma",
      "Metastatic renal/breast lytic lesion",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "humerus bone cyst chondroblastoma pathology",
    specialtyKeywords: ["humerus", "bone", "orthop", "scapula", "arm"],
  },
  biceps: {
    specialty: "Neuromuscular & Soft Tissue Pathology",
    normalHistology:
      "Polygonal type I & II skeletal muscle myofibers with peripheral subsarcolemmal nuclei arranged in fascicles invested by perimysium and endomysium.",
    keyStains: ["Gomori Trichrome (frozen)", "NADH-TR", "PAS", "Oil Red O"],
    ihcPanels: ["Dystrophin", "MHC Class I", "Desmin / MyoD1 / Myogenin", "MDM2 (liposarcoma adjacent)"],
    grossSampling:
      "Keep biopsy fresh/saline-moistened for isopentane snap-freezing if neuromuscular; for soft-tissue sarcoma resections, ink all 6 fascial margins.",
    diagnosticEntities: [
      "Inflammatory myopathy vs muscular dystrophy",
      "Rhabdomyosarcoma & intramuscular lipoma/myxoma",
      "Stain-based mitochondrial ragged-red fibers",
    ],
    recommendedWorkflow: "Trainable AI",
    knowledgeQuery: "skeletal muscle biopsy myopathy soft tissue sarcoma",
    specialtyKeywords: ["bicep", "muscle", "myopath", "soft tissue", "sarcoma"],
  },
  tongue: {
    specialty: "Head & Neck / Oral Pathology",
    normalHistology:
      "Specialized dorsal keratinized filiform/fungiform/circumvallate papillae with taste buds over intertwined three-plane skeletal muscle and minor salivary glands.",
    keyStains: ["H&E", "PAS (Candida / acinic zymogen)", "Mucicarmine"],
    ihcPanels: ["p40", "p16", "SOX10 / S100 (granular cell tumor)", "Ki-67"],
    grossSampling:
      "Pin glossectomy to corkboard; measure deepest tumor thickness & depth of invasion (DOI) in mm plus radial mucosal and deep muscular margins.",
    diagnosticEntities: [
      "Oral tongue squamous cell carcinoma (DOI staging)",
      "Granular cell tumor (pseudoepitheliomatous hyperplasia)",
      "Median rhomboid glossitis & oral dysplasia",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "oral tongue squamous carcinoma depth invasion CAP",
    specialtyKeywords: ["tongue", "oral", "gloss", "head and neck", "squamous"],
  },
  larynx: {
    specialty: "Head & Neck Pathology",
    normalHistology:
      "True vocal folds lined by non-keratinizing stratified squamous epithelium over Reinke space lamina propria, transitioning to ciliated respiratory mucosa elsewhere.",
    keyStains: ["H&E", "PAS", "Elastin"],
    ihcPanels: ["p40", "p53", "Ki-67", "Synaptophysin (neuroendocrine)", "CK5/6"],
    grossSampling:
      "Open laryngectomy posteriorly; check anterior commissure, thyroid cartilage invasion, pre-epiglottic fat, and tracheal margin.",
    diagnosticEntities: [
      "Laryngeal squamous cell carcinoma & dysplasia",
      "Squamous papillomatosis (HPV 6/11)",
      "Vocal fold polyp & laryngeal amyloidosis",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "laryngeal squamous carcinoma vocal cord dysplasia",
    specialtyKeywords: ["larynx", "vocal", "glott", "epiglott", "head and neck"],
  },
  pharynx: {
    specialty: "Head & Neck Pathology",
    normalHistology:
      "Transition from respiratory epithelium (nasopharynx) to non-keratinizing stratified squamous mucosa over Waldeyer ring lymphoid crypts (oropharynx).",
    keyStains: ["H&E", "Reticulin"],
    ihcPanels: ["p16 (HPV surrogate)", "EBER ISH (EBV nasopharynx)", "CD20 / CD3", "NUT1"],
    grossSampling:
      "Submit tonsillar/oropharyngeal crypts in entirety if occult primary workup; document mucosal margin & deep constrictor muscle clearance.",
    diagnosticEntities: [
      "HPV-associated oropharyngeal squamous carcinoma (p16+)",
      "EBV-positive nasopharyngeal non-keratinizing carcinoma",
      "Extranodal NK/T-cell & diffuse large B-cell lymphoma",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "oropharynx p16 HPV nasopharynx EBV pathology",
    specialtyKeywords: ["pharynx", "tonsil", "nasopharyn", "oropharyn", "throat"],
  },
  pelvis: {
    specialty: "Bone & Gynecologic / Pelvic",
    normalHistology:
      "Flat trabecular-rich iliac marrow cavity encased by compact cortex, sacroiliac hyaline/fibrocartilage joint, and symphyseal fibrocartilage disc.",
    keyStains: ["H&E", "Alcian Blue", "Reticulin"],
    ihcPanels: ["Brachyury (sacrococcygeal chordoma)", "IDH1 / SATB2", "CD99 / FLI1 (Ewing)"],
    grossSampling:
      "Carefully trace soft-tissue and neurovascular/sciatic notch margins prior to osseous decalcification in internal hemipelvectomy specimens.",
    diagnosticEntities: [
      "Pelvic chondrosarcoma & Ewing sarcoma",
      "Sacrococcygeal chordoma",
      "Iliac crest bone marrow trephine adequacy checks",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "pelvic chondrosarcoma Ewing chordoma pathology",
    specialtyKeywords: ["pelvis", "sacrum", "ilium", "bone", "marrow"],
  },
  female_reproductive: {
    specialty: "Gynecologic Pathology",
    normalHistology:
      "Proliferative/secretory endometrial glands & stroma atop whorled myometrium; fallopian tube fimbriated mucosa; ovarian cortex housing follicles & stroma.",
    keyStains: ["H&E", "PAS", "Reticulin"],
    ihcPanels: ["PAX8", "WT1", "p53 (mutant/wildtype)", "ER / PR", "MMR panel", "p16"],
    grossSampling:
      "Follow SEE-FIM protocol for distal fallopian tube fimbriae; ink uterine serosa and sample lower uterine segment, cervix, and deepest myometrial invasion.",
    diagnosticEntities: [
      "High-grade serous ovarian/tubal carcinoma (STIC precursor)",
      "Endometrial endometrioid carcinoma (POLE/MMR/p53)",
      "Leiomyoma vs leiomyosarcoma & cervical CIN/HSIL",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "gynecologic SEE-FIM endometrial carcinoma serous ovarian",
    specialtyKeywords: ["uterus", "ovary", "ovarian", "fallopian", "gyn", "cervix", "endometr"],
  },
  circulatory_system: {
    specialty: "Vascular & Hematopathology",
    normalHistology:
      "Endothelium-lined intima, elastic/smooth-muscle media (muscular vs elastic arteries), and vasa vasorum adventitia transitioning to thin-walled capillaries.",
    keyStains: ["H&E", "Verhoeff-Van Gieson (elastic lamina)", "Masson Trichrome", "Congo Red"],
    ihcPanels: ["CD31", "ERG", "CD34", "D2-40 (lymphatics)", "SMA", "HHV8 (Kaposi)"],
    grossSampling:
      "Cross-section temporal artery or aneurysmal segments sequentially at 2 mm intervals to catch skip lesions of giant cell arteritis.",
    diagnosticEntities: [
      "Temporal giant cell & leukocytoclastic vasculitis",
      "Atherosclerosis & medial aortic dissection",
      "Angiosarcoma & vascular malformations",
    ],
    recommendedWorkflow: "Color Analysis",
    knowledgeQuery: "vascular pathology arteritis elastic stain angiosarcoma",
    specialtyKeywords: ["vessel", "artery", "vein", "vascular", "vasculitis", "circulat"],
  },
  lymphatic_system: {
    specialty: "Hematopathology & Nodal Staging",
    normalHistology:
      "Fibrous capsule with subcapsular sinus, B-cell germinal center cortex, paracortical high endothelial venules (HEVs) & T-cells, and medullary cords.",
    keyStains: ["H&E", "Reticulin", "PAS", "Giemsa"],
    ihcPanels: ["CD20", "CD3", "CD5 / CD10 / BCL2 / BCL6", "Ki-67", "CD30 / CD15 (Hodgkin)", "Pan-CK (micrometastasis)"],
    grossSampling:
      "Slice sentinel nodes at 2 mm bread-loaf intervals perpendicular to the long axis; submit all adipose-cleared nodal tissue completely for staging.",
    diagnosticEntities: [
      "Follicular, DLBCL & Hodgkin lymphoma",
      "Sentinel node metastatic carcinoma",
      "Reactive follicular hyperplasia & necrotizing lymphadenitis",
    ],
    recommendedWorkflow: "Detection",
    knowledgeQuery: "lymph node pathology germinal center sentinel metastasis",
    specialtyKeywords: ["lymph", "node", "sentinel", "hodgkin", "immune", "hematopath"],
  },
  thorax: {
    specialty: "Thoracic & Musculoskeletal Pathology",
    normalHistology:
      "Cortical rib cages enclosing costal hematopoietic marrow joined by hyaline costal cartilage and intercostal skeletal muscle overlying parietal pleura.",
    keyStains: ["H&E", "Masson Trichrome", "Safranin-O"],
    ihcPanels: ["Calretinin / WT1", "BAP1", "SATB2", "S100", "Pan-CK"],
    grossSampling:
      "Inspect parietal pleural inner wall separately from rib periosteum in chest-wall resections; take bony rib transection margins before decalcification.",
    diagnosticEntities: [
      "Costochondral chondrosarcoma & fibrous dysplasia",
      "Solitary fibrous tumor & pleural mesothelioma",
      "Rib plasmacytoma & chest-wall soft-tissue metastasis",
    ],
    recommendedWorkflow: "Segmentation",
    knowledgeQuery: "thoracic chest wall rib pleura pathology",
    specialtyKeywords: ["thorax", "rib", "sternum", "chest", "pleura"],
  },
};

export function getOrganPathologyProfile(organ: Organ): OrganPathologyProfile {
  return ORGAN_PATHOLOGY_PROFILES[organ.id];
}

/**
 * Matches an active TissueAI CaseContextBridge (specialtyDomain / specimenLabel / caseTitle)
 * to the closest Organ in the Atlas.
 */
export function matchOrganToCaseContext(
  organs: Organ[],
  ctx: { specialtyDomain?: string; specimenLabel?: string; caseTitle?: string } | null | undefined,
): Organ | null {
  if (!ctx) return null;
  const haystack = `${ctx.specialtyDomain ?? ""} ${ctx.specimenLabel ?? ""} ${ctx.caseTitle ?? ""}`.toLowerCase();
  if (!haystack.trim()) return null;

  let best: { organ: Organ; score: number } | null = null;
  for (const organ of organs) {
    const profile = ORGAN_PATHOLOGY_PROFILES[organ.id];
    let score = 0;
    if (haystack.includes(organ.name.toLowerCase())) score += 5;
    if (haystack.includes(organ.id.replace("_", " "))) score += 4;
    for (const kw of profile.specialtyKeywords) {
      if (haystack.includes(kw.toLowerCase())) score += 2;
    }
    if (score > 0 && (!best || score > best.score)) {
      best = { organ, score };
    }
  }
  return best?.organ ?? null;
}
