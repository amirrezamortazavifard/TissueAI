# Pathologist Workstation Guide

TissueAI v2.0.0 introduces a case-centric **Pathologist Workstation** while keeping every standalone image-analysis tool independently usable.

---

## 1. Pathologist Worklist (`/worklist`)

Open **Pathologist Worklist** from the sidebar or Command Palette (`Ctrl+P`).

### Worklist Views
Filter cases across 8 operational queues:
- **All Cases**
- **My / Recent**
- **Received / Unassigned**
- **In Review**
- **Awaiting Tests / Stains**
- **Draft Reports**
- **Ready for Sign-out**
- **Signed Out / Archived**

### Actions
- **Search, Filter & Sort:** Search by accession number, title, patient pseudonym, specialty domain, or assignee; filter by priority (`Routine`, `Urgent`, `STAT`); sort by modified date, created date, or accession.
- **Create Case:** Create a local case using pseudonymous patient identifiers (avoiding unnecessary PHI).
- **New Synthetic Demo Case:** Create a visibly badged `SYNTHETIC DEMO` case for training or testing without mixing with real cases.
- **Archive / Restore:** Archiving is **non-destructive**—all specimens, slides, observations, and report versions remain preserved and can be restored at any time.

---

## 2. Case Workspace (`/cases/:caseId`)

Click **Open** on any case to enter the **Case Workspace**.

### Specimens & Slides Hierarchy
Build and inspect the full pathology hierarchy:
`PatientReference → Encounter → Case → Specimen → Part → Block → Slide → ImageAsset`
1. Click **Add Specimen** to record specimen label, type, and anatomic site.
2. Add **Blocks** (with fixative) and **Slides** (with stain name and category: `H&E`, `IHC`, `Special Stain`, `IF`, `ISH`, `Cytology`).
3. Click **Attach Image Ref** to link a WSI or microscopy file (`.svs`, `.ndpi`, `.mrxs`, `.tif`, `.png`, `.jpg`, etc.) **by reference**—large slide files are never duplicated into case JSON.
4. Use the quick-launch buttons on any attached image (`Agent / WSI`, `Detection`, `Segmentation`, `Color / Stain`, `Editor`, `Morphometry`, `Spatial`, `Batch`) to open that slide directly in the corresponding module with the **Case Context Banner** active at the top.

### Observations & Ancillary Studies
- Record categorized pathologist observations (`Microscopic`, `Gross`, `Cytology`, `Clinical Correlation`).
- Track ancillary studies (`IHC`, `Special Stain`, `FISH/ISH`, `Molecular`) through `Requested → Ordered → Received → Reviewed / Cancelled`.

### IHC & Biomarkers Tab
- Evaluate marker-specific, versioned rules for **ER**, **PR**, **HER2**, **Ki-67**, and **PD-L1** (`Research Use Only`).
- Pixel-level DAB+ % is recorded separately from cell-level counts (`Positive Cells / Total Tumor Cells`), computed rule output, and pathologist override.

### Molecular & Clinical Lab Tab
- **Molecular Pathology:** Record NGS, PCR, FISH, and ISH findings with Gene, HGVS `c.` / `p.`, VAF %, classification, and source report provenance.
- **Clinical Lab & Hematopathology:** Record `CBC`, `Flow Cytometry`, `Cytogenetics`, `Chemistry`, `Coagulation`, and `Microbiology` results while preserving original units, reference ranges, and abnormal flags.

### Cytology Tab
- Record specimen-specific cytology assessments using the appropriate reporting system (`Bethesda Thyroid 2023`, `Bethesda Cervical`, `The Paris System` for urine, or `International System` for serous fluid).

### AI QC, Consults & Interoperability Tab
- **Manual AI QC:** Review AI runs recorded from Detection and mark each as **Accept** or **Reject** with a reason.
- **Consultations:** Track `Second Opinion`, `Peer Review`, and `Tumor Board` requests.
- **Standards Exports:**
  - **Export HL7 FHIR Bundle:** Generates a FHIR `Bundle` containing `Patient`, `Encounter`, `Specimen`, `Observation`, and `DiagnosticReport` resources.
  - **Export Consult Package:** Exports a structured JSON case package with full provenance (referencing large slide paths rather than embedding raw buffers).
  - **Export Report (.md):** Exports the active report draft as formatted Markdown.

### Report Draft & Human Sign-Out
- Choose a versioned **Synoptic Template** (`Generic Surgical Biopsy`, `Generic Surgical Resection`, `Cytopathology Specimen-Specific`, `Hematopathology Integrated`) and fill structured fields alongside Clinical Info, Gross, Microscopic, Final Diagnosis, Comment, and Pending Studies.
- Click **Save Draft Version** to snapshot a versioned revision.
- **Sign-Out:** Requires clicking **Sign Out (Human Confirmation)**, entering the signing pathologist's name, and explicitly checking the confirmation box. AI tools cannot sign out a report autonomously.

---

## 3. Pathology Knowledge Library (`/knowledge`)

- Browse verified official reference links (WHO/IARC, CAP, ICCR, DICOM WSI, HL7 FHIR Diagnostics, IHE Anatomic Pathology, OpenSlide, OME/OME-NGFF) with edition/version and license metadata.
- Click **Add Local Document** to index your own open-access guidelines or institutional SOPs locally, then use **Search Index** for offline retrieval across both the source registry and your local documents.
