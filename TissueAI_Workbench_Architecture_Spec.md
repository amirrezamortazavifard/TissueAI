# سند معماری اطلاعات، تجربه کاربری و بازطراحی Workflow نرم‌افزار TissueAI

**نسخه سند:** 1.0  
**هدف:** بازآرایی معماری اطلاعات، ناوبری و جریان‌های کاری TissueAI با حفظ ۱۰۰٪ قابلیت‌های موجود  
**مخاطب:** Antigravity، مهندس ارشد نرم‌افزار، طراح محصول و توسعه‌دهندگان TissueAI  
**نوع محصول:** Desktop-first، Offline-first، Digital Pathology / Computational Histology Workbench  
**اصل غیرقابل مذاکره:** هیچ قابلیت، ابزار، صفحه کاربردی، مدل، فرمت فایل، مسیر پردازشی یا توانمندی موجود نباید حذف یا بی‌اثر شود.

---

## 0. خلاصه اجرایی

TissueAI نباید به مجموعه‌ای از صفحات مستقل تبدیل شود که هرکدام یک ابزار جداگانه و یک مسیر کاری جدا دارند. هدف این بازطراحی تبدیل محصول به یک **Workspace-centric, IDE-style Workbench** است: محیط کاری یکپارچه‌ای با پوسته ثابت، Context مشخص، سند/تصویر مرکزی، پنل‌های ابزار وابسته به زمینه، سیستم فرمان یکپارچه، مدیریت پردازش‌های پس‌زمینه و جریان‌های کاری قابل پیش‌بینی.

این سند پیشنهاد می‌کند که از چند خانواده الگو به‌صورت ترکیبی استفاده شود:

- **Application Shell Architecture:** پوسته ثابت و مشترک برنامه.
- **Workspace-centric Architecture:** سازمان‌دهی قابلیت‌ها پیرامون محیط کاری کاربر.
- **Document-oriented Workbench:** نگهداری اسناد کاری مانند اسلاید، تصویر، کیس و پروژه در ناحیه مرکزی.
- **Dockable Tool Windows / Panels:** پنل‌های تخصصی قابل باز و بسته‌شدن، تغییر اندازه و در صورت پشتیبانی معماری فعلی، جابه‌جایی.
- **Context-aware UI:** تغییر ابزارها، تنظیمات و فرمان‌های برجسته بر اساس Workspace، سند، انتخاب و مرحله کار.
- **Command Registry / Command-based UI:** یک منبع اصلی برای فرمان‌ها که از منو، Toolbar، Context Menu، Shortcut و Command Palette قابل فراخوانی باشد.
- **Task-oriented Workflow Design:** سازمان‌دهی مسیرها بر اساس کار واقعی کاربر، نه بر اساس نام کامپوننت‌ها یا فناوری داخلی.
- **Plugin-ready / Extensible Feature Architecture:** آماده‌بودن معماری برای افزودن قابلیت‌های جدید بدون آشفته‌کردن هسته؛ بدون الزام به ساخت یک Plugin Runtime کامل در این مرحله.
- **Event-driven Background Job Management:** مستقل‌کردن پردازش‌های طولانی از عمر صفحات و کامپوننت‌ها.

این‌ها یک استاندارد واحد با نام رسمی واحد نیستند؛ ترکیبی از الگوهای محصول، UI و معماری نرم‌افزارند.

### نتیجه‌ای که باید حاصل شود

کاربر باید بتواند بدون شناخت ساختار داخلی TissueAI:

1. بفهمد در کدام محیط کاری قرار دارد.
2. بفهمد در حال کار روی چه Case، Project، Slide یا Image است.
3. ابزار متناسب با همان Context را پیدا کند.
4. عملیات را با مراحل مشخص Configure → Run → Review → Save/Export انجام دهد.
5. نتیجه تحلیل را کنار تصویر و نتایج قبلی ببیند.
6. از یک محیط به محیط دیگر برود، بدون آنکه وضعیت کاری‌اش بی‌دلیل از بین برود.
7. قابلیت‌های تخصصی و کم‌کاربرد را همچنان داشته باشد، اما مجبور نباشد همیشه همه آن‌ها را ببیند.

---

# 1. اصول پایه و محدودیت‌های قطعی

## 1.1. حفظ کامل قابلیت‌ها

این بازطراحی یک پروژه حذف قابلیت یا ساده‌سازی از طریق کم‌کردن امکانات نیست. **Feature Parity = 100%** الزام اصلی است.

موارد زیر باید حفظ شوند:

- تمام قابلیت‌های کاربردی موجود.
- تمام صفحات و مسیرهای مؤثر موجود، مگر اینکه صرفاً به مسیر جدید Redirect شوند و عملکرد آن‌ها در محل جدید باقی بماند.
- تمام عملیات، دکمه‌ها، منوها، Context Menuها، Dialogها، Tabها، Shortcutها و فرمان‌ها.
- تمام پشتیبانی‌های موجود از فرمت‌های تصویر، WSI، داده، مدل و خروجی.
- تمام موتورهای Rust و سرویس‌های Backend.
- تمام قابلیت‌های ONNX، GGUF، LLM، MCP، GPU، Batch، Editor، 3D و ابزارهای تحلیلی موجود.
- تمام قابلیت‌های Clinical، Research، Annotation، Reporting و Export که واقعاً در کد وجود دارند.
- تمام رفتارهای موجودی که حفظ آن‌ها برای سازگاری با داده‌های ذخیره‌شده یا کاربران ضروری است.

هیچ قابلیت نباید صرفاً به این دلیل که در Navigation جا نمی‌شود، حذف شود. اگر قابلیتی کم‌کاربرد است، باید در زیرگروه، پنل زمینه‌ای، Command Palette یا بخش Advanced قرار گیرد.

## 1.2. حفظ هویت بصری فعلی

- هویت تیره، حرفه‌ای و مبتنی بر فضای پزشکی/علمی حفظ شود.
- ظاهر فعلی TissueAI به‌طور کامل و بی‌دلیل جایگزین نشود.
- رنگ‌های Navy، Cyan و Accentهای فعلی در صورت سازگاری با Design System حفظ شوند.
- از Divider سفید، خطوط پرکنتراست و تزئینات غیرضروری اجتناب شود.
- زیبایی بصری نباید بر وضوح سلسله‌مراتب، خوانایی، تراکم اطلاعات و کارایی غلبه کند.
- هر تغییری باید دلیل UX مشخص داشته باشد.

## 1.3. محدودیت‌های فنی

با توجه به معماری شناخته‌شده پروژه، احتمالاً Stack شامل مواردی مانند Tauri v2، React، TypeScript، Vite، Tailwind، Rust، Zustand و موتورهای پردازش تصویر است؛ اما Agent باید نسخه‌ها، کتابخانه‌ها و معماری واقعی را از مخزن استخراج کند و هیچ‌چیز را فرض قطعی نگیرد.

- از تعویض Framework یا بازنویسی کل Frontend خودداری شود.
- وابستگی جدید فقط در صورت ضرورت روشن اضافه شود.
- از ساخت یک State Management موازی بدون بررسی Storeهای موجود خودداری شود.
- موتورهای WSI، Image Processing، Model Inference و Jobهای Rust بی‌دلیل بازنویسی نشوند.
- مهاجرت دیتابیس یا فرمت ذخیره‌سازی نباید بخشی از بازطراحی UI باشد، مگر اینکه برای حفظ عملکرد ضروری و با سازگاری عقب‌رو طراحی شده باشد.
- کدهای سالم و پایدار فقط برای یکسان‌سازی ظاهری بازنویسی نشوند.

## 1.4. اصل عدم جعل قابلیت

اگر قابلیتی در مخزن وجود ندارد، آن را به‌عنوان یک قابلیت آماده و عملیاتی اضافه نکن. می‌توان محل معماری آینده را مستند کرد، اما Placeholder، دکمه بی‌عمل یا صفحه‌ای که صرفاً ظاهر دارد نباید ساخته شود.

---

# 2. چرا نرم‌افزارهای بزرگ گیج‌کننده نمی‌شوند؟

نرم‌افزارهایی مانند Visual Studio امکانات فراوان دارند، اما کاربر مجبور نیست همه قابلیت‌ها را به‌صورت هم‌زمان ببیند یا ساختار درونی نرم‌افزار را بداند.

## 2.1. یک Shell ثابت

کاربر در تمام محیط‌ها یک ساختار ثابت می‌شناسد:

- Header / Main Menu
- Workspace Navigation
- Central Document Area
- Tool Panels
- Properties / Inspector
- Output / Problems / Jobs
- Status Bar

محتوا و ابزارها تغییر می‌کنند، اما قواعد فضایی و رفتاری محیط ثابت می‌مانند.

## 2.2. سلسله‌مراتب Context

Context باید مشخص کند که دستورات و پنل‌های مرتبط کدام‌اند. انتخاب یک Case، Slide، ROI، Model یا Analysis Run باید وضعیت جاری را برای اجزای مربوطه روشن کند.

## 2.3. جداسازی Document Windows از Tool Windows

- **Document:** چیزی که کاربر روی آن کار می‌کند؛ مانند Slide، Image، Case، Dataset، Report یا Project.
- **Tool Window:** ابزاری که روی Document یا Selection عمل می‌کند؛ مانند Detection، ROI Manager، Layers، Properties یا Results.

یک ابزار نباید به‌اشتباه یک Workspace مستقل تلقی شود.

## 2.4. یک فرمان، چند مسیر اجرا

هر عملیات منطقی باید در یک Command Registry تعریف شود و می‌تواند از چند مسیر در دسترس باشد:

- منوی اصلی
- Toolbar
- Context Menu
- Shortcut
- Command Palette
- دکمه داخل پنل ابزار

این مسیرها باید در نهایت همان Command را اجرا کنند؛ نه اینکه چند پیاده‌سازی متفاوت و ناسازگار از یک عملیات ایجاد کنند.

## 2.5. Progressive Disclosure

گزینه‌های ضروری در دسترس و واضح باشند. تنظیمات پیچیده و تخصصی در بخش Advanced، Expandable Sections یا پنل‌های زمینه‌ای قرار گیرند. هیچ قابلیت حذف نمی‌شود؛ فقط سطح نمایش آن بر اساس نیاز تغییر می‌کند.

## 2.6. Persistence و استقلال Jobها

محیط باید تا حد منطقی وضعیت کاری را حفظ کند، اما پردازش طولانی نباید به Mounted بودن یک صفحه وابسته باشد.

- Workspace/UI Session State: موقعیت پنل‌ها، تب‌ها، انتخاب، ابزار فعال و تنظیمات محیط.
- Domain State: اطلاعات Case، Project، Slide، Annotation، ROI، Model و نتایج.
- Job State: وضعیت پردازش مستقل شامل Queue، Progress، Cancel، Error و Result Reference.

این سه دسته نباید بدون تفکیک در یک State بزرگ و مبهم مخلوط شوند.

---

# 3. الگوهای مرجع و آنچه باید از آن‌ها آموخت

این بخش به‌معنی کپی‌کردن ظاهر نرم‌افزارهای دیگر نیست؛ فقط اصول معماری و Workflow آن‌ها باید متناسب با TissueAI اقتباس شود.

## 3.1. Visual Studio — الگوی پوسته IDE و پنجره‌های ابزار

الگوهای قابل اقتباس:

- Shell ثابت.
- Document Tabs در مرکز.
- Tool Windows در اطراف.
- Properties/Inspector وابسته به Selection.
- Command System مشترک.
- Context Menu و Shortcut منسجم.
- Layout Persistence.
- Extension Points.

## 3.2. QuPath — الگوی پروژه و داده پاتولوژی

الگوهای قابل اقتباس:

- گروه‌بندی تصاویر مرتبط در Project.
- دسترسی سریع به تصاویر و Thumbnailها.
- ارتباط Annotation، داده‌های تحلیل و Script/Classifier با پروژه.
- امکان بازکردن یک تصویر برای بررسی سریع بدون تحمیل فرآیند Project.
- جریان ساده Open → Navigate → Annotate → Analyze → Measure → Export.

## 3.3. napari — الگوی Scientific Viewer، Layer و Command Model

الگوهای قابل اقتباس:

- Viewer مرکزی.
- Layer List و Layer Controls.
- تفکیک Data Model از UI.
- Event-driven synchronization بین مدل و رابط.
- Command Registry برای Menu، Shortcut و عملیات.
- Widgetهای افزونه‌ای که با Viewer و Layerها تعامل می‌کنند.

## 3.4. CellProfiler — الگوی Pipeline و Reproducibility

الگوهای قابل اقتباس:

- پردازش به‌صورت Pipeline از مراحل روشن.
- قابلیت ذخیره، تکرار و اشتراک Pipeline.
- جداسازی Input، Metadata، Grouping، Processing و Outputs.
- Batch/High-throughput Processing.
- ثبت پارامترها و امکان بازتولید نتایج.

## 3.5. Imaris — الگوی محیط Visualization سه‌بعدی

الگوهای قابل اقتباس:

- محیط سه‌بعدی اختصاصی و متمرکز.
- تفکیک Scene، Objects، Measurements و Properties.
- کنترل دید، انتخاب و نمایش اشیای سه‌بعدی.
- ارائه نتایج اندازه‌گیری و Classification کنار Visualization.

---

# 4. معماری اطلاعات هدف (Target Information Architecture)

این بخش معماری هدف پیشنهادی است. Agent باید آن را با Feature Inventory واقعی تطبیق دهد. نام‌ها و گروه‌ها باید در صورت نیاز با ساختار موجود سازگار شوند؛ وجود یک گروه در این سند به‌معنای وجود قطعی آن در مخزن نیست.

## 4.1. Global Application Shell

پوسته سراسری باید در تمام Routeهای اصلی ثابت باشد و شامل این نواحی باشد:

1. **Top Bar:** نام TissueAI، Workspace Switcher، Global Search/Command، Notifications و وضعیت سیستم.
2. **Primary Navigation:** فقط مقصدهای کاری سطح بالا؛ نه فهرست تمام ابزارها.
3. **Central Work Area:** محتوای اصلی؛ صفحات Workspace یا Document Tabs.
4. **Contextual Tool Area:** پنل‌های ابزار متناسب با محتوای جاری.
5. **Bottom Activity / Jobs Area:** پردازش‌های در حال اجرا، خروجی‌ها، رویدادها و هشدارها، در صورت وجود.
6. **Status Bar:** وضعیت پروژه/سند، ذخیره‌سازی، پردازش، GPU/Runtime در صورت وجود و اطلاعات مرتبط.

## 4.2. گروه‌های سطح اول پیشنهادی

گروه‌های زیر باید بعد از Feature Inventory نهایی شوند؛ قابلیت‌های موجود باید در نزدیک‌ترین گروه معنایی قرار گیرند.

### A. Home / Overview

- داشبورد
- Recent Work
- Active Workspace
- Recent Cases / Projects / Slides (متناسب با قابلیت واقعی)
- Active Jobs
- Notifications / System Status

Home باید نقطه شروع و بازگشت باشد، نه تکرار تمام صفحات برنامه.

### B. Clinical Workspace (فقط اگر این امکانات واقعاً موجودند)

- Worklist
- Cases
- Case Workspace
- Specimens / Blocks / Slides
- Observations
- IHC / Biomarkers
- Molecular / Clinical Lab
- Cytopathology
- Reports / Synoptic Reporting
- Consultation / Sign-out / Archive
- Clinical Export / Interoperability

این بخش باید از Research جدا باشد؛ اصطلاحات، وضعیت‌ها و هدف کاربر در این دو محیط یکسان نیستند.

### C. Research Workspace (فقط اگر این امکانات واقعاً موجودند)

- Research Projects
- Cohorts / Datasets
- Image Collections
- Annotation / Labeling
- Experiments
- Analysis Results
- Model Evaluation
- Research Exports

### D. Slide Lab / Image Workbench

این بخش مرکز کار تصویری TissueAI است:

- Recent Slides / Images
- Slide Workbench
- ROI / Annotation Manager
- Image Analysis
- Quantitative Analysis
- Spatial Analysis / Registration
- Batch Processing
- Results / Analysis History

Detection، Segmentation، Stain Analysis، Editor و Morphometry نباید لزوماً به‌عنوان صفحات هم‌سطح در Navigation اصلی باقی بمانند. آن‌ها در محیط Slide Workbench به‌صورت Tools/Tasks در دسترس باشند، مگر اینکه بررسی کد نشان دهد یک قابلیت واقعاً Workspace مستقل و موجهی است.

### E. AI Studio

- Model Library / Registry
- Model Details
- Inference / Model Runner
- Training
- Validation / Evaluation
- Dataset/Annotation Integration
- Local LLM / Providers
- Pathology Copilot / Agent Workspace
- MCP / Integrations
- AI Runtime / Monitoring (در صورت وجود)

صفحه‌های مختلف نصب یا مدیریت مدل نباید Registryهای مستقل ایجاد کنند. یک منبع اصلی برای Model Metadata، نسخه‌ها، فایل‌ها و وضعیت نصب وجود داشته باشد.

### F. Visualization & Learning

- 3D Cellular Studio / 3D Viewer
- Anatomy Atlas
- Knowledge / Reference Library

3D Visualization و Learning از نظر هدف متفاوت‌اند، اما می‌توانند زیر یک گروه سطح بالا قرار گیرند؛ زیرصفحه‌ها و Context آن‌ها باید شفاف باشد.

### G. Platform / System

- Settings
- Storage / File Management
- Diagnostics
- Runtime / GPU Status
- Job Manager
- Logs / Audit (در صورت وجود)
- About / Updates

موارد مدیریتی و تنظیمات نباید با ابزارهای تخصصی تحلیل تصویر مخلوط شوند.

## 4.3. قانون طراحی Navigation

- Sidebar فقط مقصدهای سطح بالا و زیرگروه‌های اصلی را نمایش دهد.
- از نمایش تمام ابزارهای تخصصی در سطح اول اجتناب شود.
- گروه‌ها باید قابل Collapse باشند و وضعیت باز/بسته‌شدنشان حفظ شود.
- Active Item، Active Workspace و Parent Section باید به‌وضوح مشخص باشند.
- Breadcrumb در مسیرهای عمیق، Context را روشن کند.
- تعداد گزینه‌های سطح اول محدود و قابل اسکن باشد؛ هدف، وضوح است نه رسیدن به یک عدد ثابت.
- اصطلاحات از زبان کاربر حوزه پاتولوژی/تحلیل تصویر انتخاب شوند، نه از نام کامپوننت یا نام داخلی Route.
- اگر یک قابلیت از چند نقطه در دسترس است، مقصد اصلی آن یکسان باشد.

---

# 5. مدل Workspace و Document

## 5.1. Workspace چیست؟

Workspace یک محیط کاری با هدف مشخص، داده‌های جاری، مجموعه ابزارهای مرتبط و قواعد Context است. Workspace صرفاً یک صفحه یا Route نیست.

نمونه‌های احتمالی:

- Clinical Case Workspace
- Research Project Workspace
- Slide Analysis Workspace
- AI Model Workspace
- 3D Visualization Workspace

Agent باید ابتدا مشخص کند کدام Workspaceها در محصول واقعاً لازم‌اند و کدام موارد صرفاً زیرصفحه یا پنل هستند.

## 5.2. Document چیست؟

Document یک شیء کاری است که در ناحیه مرکزی باز می‌شود و کاربر مستقیماً روی آن کار می‌کند.

نمونه‌ها، در صورت وجود:

- Whole Slide Image
- Microscopy Image
- Case
- Research Project
- Dataset
- Report
- 3D Scene
- Model Configuration

## 5.3. Tool Window چیست؟

Tool Window پنلی است که به Document یا Selection جاری متصل است و عملیات تخصصی را انجام می‌دهد.

نمونه‌ها:

- Layers
- ROI Manager
- Detection
- Segmentation
- Properties
- Model Configuration
- Results
- History
- Measurements
- Copilot

پنل‌ها باید امکان Collapse و تغییر اندازه داشته باشند. Drag-and-drop docking کامل فقط در صورت تناسب با کتابخانه‌ها و معماری فعلی پیاده‌سازی شود؛ برای رسیدن به UX خوب، وجود پنل‌های Resizable و Tabbed در ابتدا کافی است.

---

# 6. Unified Slide Workbench — محیط مرکزی تحلیل تصویر

این مهم‌ترین بخش تجربه کاربری پیشنهادی است.

## 6.1. هدف

تمام ابزارهایی که روی یک Slide/Image کار می‌کنند باید در یک Workbench مشترک استفاده شوند، نه اینکه هر ابزار کاربر را به یک صفحه مستقل با Viewer و State جداگانه منتقل کند.

## 6.2. ساختار پیشنهادی

### A. Context Bar / Document Header

نمایش اطلاعات متناسب با داده جاری:

- Case ID یا Project ID، در صورت اتصال
- Specimen / Block، در صورت وجود
- Slide / Image Name
- Image Format / Stain / Modality، در صورت وجود
- وضعیت ذخیره‌سازی و Dirty State
- Calibration / Pixel Size / Magnification، در صورت پشتیبانی
- مسیر یا وضعیت اتصال سند به Case/Project

اطلاعات حساس نباید در Log یا Telemetry غیرضروری نوشته شوند.

### B. Left Tool Rail / Tool Panel

ابزارها بر اساس ماهیت گروه‌بندی شوند، نه فقط نام قابلیت:

1. **Navigate:** Pan، Zoom، Fit، Navigator و ابزارهای پیمایش.
2. **Annotate:** ROI، Shapes، Points، Brush، Labels و Annotationهای موجود.
3. **Image Processing:** Color/Stain، Filter، Editor و Preprocessing.
4. **AI Analysis:** Detection، Segmentation، Classification و سایر Inferenceها.
5. **Quantification:** Morphometry، Measurements، Counting و Spatial Analysis.
6. **Registration / Multi-image:** Registration، Compare و ابزارهای چنداسلایدی.
7. **3D / Visualization:** ابزارهای سه‌بعدی مرتبط با سند، در صورت وجود.

این دسته‌بندی اولیه است و باید با ابزارهای واقعی کد تطبیق یابد. هیچ Tool موجودی نباید حذف یا بی‌دسترسی شود.

### C. Center Canvas

- یک Viewer مرکزی برای سند فعال، با رعایت معماری WSI فعلی.
- تعویض Tool نباید Pan/Zoom، موقعیت View، Slide Selection یا Selection را ناخواسته Reset کند.
- ابزارهای مختلف باید از همان Viewer و همان Selection Model استفاده کنند.
- خروجی‌ها به‌صورت Overlay/Layer نمایش داده شوند، اگر معماری فعلی پشتیبانی می‌کند.
- نباید برای هر Tool یک Viewer سنگین مستقل Mount شود، مگر ضرورت فنی اثبات‌شده.

### D. Right Inspector / Context Panel

این پنل براساس Tool یا Selection فعال تغییر کند.

نمونه:

- Detection: Model، Input Scope، Confidence، Thresholds، Options، Run.
- Segmentation: روش، Parameters، Seed/Threshold، Post-processing.
- Stain Analysis: Stain vectors، Separation، Color parameters.
- Morphometry: Measurement Settings، Units، Calibration.
- ROI: Metadata، Geometry، Classification، Lock/Visibility.
- Model: Model Version، Runtime، Device، Input Constraints.

تنظیمات پیشرفته باید در بخش Advanced قرار گیرند، اما هیچ پارامتر موجودی حذف نشود.

### E. Bottom Results / Activity Panel

پنل پایین با Tabهای منطقی و متناسب با قابلیت‌های موجود:

- Results
- Measurements
- Annotations / ROI
- Analysis History
- Console / Logs (اگر وجود دارد)
- Jobs / Queue
- Export

این پنل باید قابل Collapse و تغییر اندازه باشد و نباید فضای Canvas را بی‌دلیل اشغال کند.

## 6.3. چرخه استاندارد هر تحلیل

هر Tool تا حد ممکن از یک الگوی یکسان پیروی کند:

1. **Select Input:** انتخاب Slide/Image/ROI/Layer/Batch.
2. **Configure:** انتخاب Model، پارامترها، Runtime و تنظیمات.
3. **Validate:** بررسی ورودی‌ها، فرمت، Calibration و محدودیت‌ها.
4. **Run:** اجرای عملیات و ارائه وضعیت واضح.
5. **Review:** نمایش نتیجه روی Canvas و در Results.
6. **Accept / Reject / Refine:** بررسی انسانی، در موارد مرتبط.
7. **Save / Export:** ذخیره نتیجه یا خروجی.

این الگو نباید قابلیت‌های خاص هر ابزار را محدود کند؛ فقط یک Skeleton رفتاری مشترک ایجاد می‌کند.

## 6.4. Results Provenance

هر اجرای تحلیل باید تا حدی که داده‌های موجود اجازه می‌دهند، اطلاعات زیر را نگه دارد:

- نوع عملیات
- Document/Input Reference
- ROI/Selection Reference
- Model ID و Version، در صورت استفاده
- Parameter Snapshot
- Runtime / Device، در صورت موجودبودن
- Start / End Time
- Status: Queued، Running، Completed، Failed، Cancelled
- Output References
- Error/Warning Details
- Review Status، اگر تأیید انسانی بخشی از Workflow است

نتیجه تحلیل نباید فقط یک Overlay بی‌نام باشد که معلوم نیست توسط کدام مدل، با چه پارامترهایی و روی کدام ورودی تولید شده است.

---

# 7. Workflowهای اصلی TissueAI

این Workflowها مدل هدف‌اند و باید با قابلیت‌های موجود تطبیق داده شوند. هیچ صفحه‌ای نباید صرفاً برای تکمیل این نمودار ساخته شود، مگر اینکه عملکرد واقعی پشت آن وجود داشته باشد.

## 7.1. Quick Standalone Image Workflow

هدف: بازکردن یک تصویر بدون نیاز به ساخت Case یا Project.

`Open Image / WSI → Slide Workbench → Select Tool → Configure → Run → Review → Export`

- اتصال به Case/Project باید اختیاری و قابل انجام بعدی باشد.
- مسیر Quick Open نباید کاربر را مجبور به ساخت Workspace رسمی کند.
- وضعیت کاری باید در صورت امکان به‌صورت Session/Recent Work حفظ شود.

## 7.2. Clinical Workflow

فقط در صورتی که امکانات Clinical در محصول وجود دارد:

`Worklist → Select Case → Case Workspace → Specimen/Block/Slide → Slide Workbench → Analysis/Observations → Review/QC → Report → Human Approval/Sign-out`

- Clinical و Research از نظر زبان و Status با یکدیگر مخلوط نشوند.
- خروجی AI با تشخیص قطعی متخصص اشتباه نشود.
- Sign-out یا تأیید بالینی نباید به‌صورت خودکار توسط AI انجام شود.
- وضعیت‌های حساس، مسئولیت‌ها و تغییرات باید قابل ردیابی باشند.

## 7.3. Research Workflow

`Research Project → Dataset/Cohort → Import/QC → Preprocess → Annotation/ROI → Analysis → AI Inference/Training → Validation → Results/Export`

- اجرای روی چند تصویر باید از Batch/Job Manager استفاده کند.
- Pipeline و پارامترها باید تا حد امکان قابل بازتولید باشند.
- داده‌های تحقیقاتی با Case بالینی مخلوط نشوند، مگر لینک صریح و پشتیبانی‌شده وجود داشته باشد.

## 7.4. AI Model Workflow

`Model Library → Select Model → Inspect Metadata/Compatibility → Configure Runtime → Select Input → Inference → Review Output → Save/Export`

برای Training:

`Dataset → Annotation/Labels → Training Configuration → Training Run → Validation → Model Artifact → Model Registry`

- فقط یک منبع اصلی Model Registry وجود داشته باشد.
- هر صفحه‌ای که به مدل نیاز دارد از همان Registry انتخاب کند.
- نصب مدل، اجرای مدل و آموزش مدل سه عملیات متفاوت‌اند و نباید تحت یک نام مبهم ادغام شوند.
- مدل محلی، مدل ابری و وضعیت Runtime باید از نظر بصری قابل تشخیص باشند.

## 7.5. Batch Workflow

`Select Dataset/Slides → Configure Pipeline → Validate Inputs → Enqueue → Monitor Jobs → Inspect Failures → Review Results → Export`

- بسته‌شدن صفحه نباید پردازش را متوقف کند.
- Cancel/Retry فقط در صورت پشتیبانی Backend ارائه شود.
- نمایش Progress باید واقعی و از Backend دریافت شود؛ Progress ساختگی ممنوع است.
- خطاها باید به سند و مرحله مربوطه مرتبط باشند.

## 7.6. 3D / Learning Workflow

- 3D Cellular Studio باید برای مشاهده، Import و تعامل با Scene و Objects باشد.
- Anatomy Atlas باید تجربه آموزشی/مرجع داشته باشد.
- Knowledge Library برای محتوای مرجع و مستندات باشد.
- این سه محیط نباید به‌اشتباه یک نوع Tool یا یک Workspace واحد تلقی شوند.

---

# 8. طبقه‌بندی و نام‌گذاری قابلیت‌ها

## 8.1. چهار نوع عنصر را با هم مخلوط نکن

1. **Workspace:** محیطی که کاربر در آن یک هدف یا نوع کار را دنبال می‌کند.
2. **Document / Asset:** چیزی که کاربر روی آن کار می‌کند.
3. **Tool / Command:** عملیاتی که روی Document یا Selection اجرا می‌شود.
4. **Platform Service:** سرویس زیرساختی که چند محیط از آن استفاده می‌کنند.

مثال:

| عنصر | نوع درست |
|---|---|
| Clinical Case Workspace | Workspace |
| Research Project | Workspace / Domain Object (بسته به پیاده‌سازی) |
| WSI Slide | Document / Asset |
| Detection | Tool / Command |
| Segmentation | Tool / Command |
| Model Registry | Platform Service / AI Studio Destination |
| Job Manager | Platform Service / Activity Panel |
| ROI Manager | Shared Tool Window |
| 3D Scene | Document |
| Anatomy Atlas | Learning Destination |

## 8.2. قانون نام‌گذاری

- نام باید کار مورد انتظار را توضیح دهد.
- نام داخلی کامپوننت، مخفف مبهم یا واژه عمومی نباید عنوان اصلی UI باشد.
- نام‌گذاری فنی در Tooltip/Metadata قابل نمایش است.
- واژگان در کل برنامه باید ثابت باشند.
- `Model Library`، `Model Registry` و `Model Manager` نباید به سه مقصد متناقض تبدیل شوند؛ یک نام اصلی انتخاب شود و کاربردهای زیرمجموعه روشن باشند.

نمونه‌های قابل بررسی (نه جایگزینی کورکورانه):

| نام مبهم احتمالی | نام توصیفی‌تر |
|---|---|
| AI Apps | Model Library / AI Tools، بسته به عملکرد واقعی |
| Trainable | Model Training & Validation |
| Three | 3D Cellular Studio |
| Agent Workspace | AI Copilot Workspace |
| Multi-Slide | Batch Processing یا Multi-slide Viewer، بر اساس عملکرد |
| Knowledge | Reference Library / Knowledge Center |

---

# 9. Command System و Global Search

## 9.1. Command Registry واحد

هر فرمان باید در یک محل اصلی تعریف شود و حداقل Metadata زیر را داشته باشد:

- `id`
- `label`
- `description`
- `category`
- `keywords`
- `icon` (در صورت نیاز)
- `shortcut` (اگر تعریف شده)
- `availability/context predicate`
- `execute handler`
- `danger/destructive flag` در صورت نیاز

این ساختار باید با Framework فعلی سازگار باشد و نباید برای یک پروژه کوچک، سیستم پیچیده Plugin API از صفر ساخته شود.

## 9.2. Command Palette

قابلیت‌های قابل جست‌وجو باید از یک Command Palette قابل کشف باشند:

- Open Slide / Image
- Open Case / Project
- Run Detection
- Run Segmentation
- Open Model Library
- Open ROI Manager
- Show Results
- Toggle Panels
- Settings
- سایر فرمان‌های واقعی موجود

فرمان‌های نامرتبط با Context می‌توانند غیرفعال یا در نتایج با برچسب Context نمایش داده شوند؛ نباید کاربر را به مسیر بی‌معنی بفرستند.

## 9.3. میانبرها

- Shortcutها باید تداخل نداشته باشند.
- تمام Shortcutهای فعلی بررسی و ثبت شوند.
- اگر میانبری تغییر می‌کند، جایگزین و راه سازگاری مشخص شود.
- Command Palette، Search و Chat Input نباید بی‌دلیل یک Shortcut مشترک و متعارض داشته باشند.
- کاربر باید بتواند Shortcutهای موجود را از یک صفحه واحد ببیند.

---

# 10. Context Model و State Management

## 10.1. هدف

تمام پنل‌ها باید درباره Context سند و انتخاب جاری برداشت یکسان داشته باشند. اگر کاربر Slide را تغییر داد، پنل Detection، ROI، Layers، Properties و Results باید با Context جدید هماهنگ شوند.

## 10.2. Context پیشنهادی

یک مدل مفهومی با فیلدهای اختیاری مانند موارد زیر در نظر گرفته شود؛ Agent باید آن را با Store و Domain Model فعلی تطبیق دهد و از ایجاد State موازی خودداری کند:

```ts
interface WorkspaceContext {
  workspaceType?: string;
  workspaceId?: string;
  projectId?: string;
  caseId?: string;
  specimenId?: string;
  blockId?: string;
  slideId?: string;
  imageId?: string;
  documentId?: string;
  activeToolId?: string;
  selectedRoiId?: string;
  selectedLayerId?: string;
  activeModelId?: string;
  activeAnalysisRunId?: string;
}
```

این Interface صرفاً نمونه مفهومی است؛ Agent نباید بدون بررسی، همین Type را عیناً به پروژه تحمیل کند.

## 10.3. قوانین State

- Domain State، UI State و Job State تفکیک شوند.
- Context باید منبع حقیقت مشخص و واحد داشته باشد.
- پنل‌ها نباید نسخه‌های محلی متناقض از Slide ID یا ROI ID نگه دارند.
- تغییر Context باید Event/Action مشخص داشته باشد.
- هنگام تغییر Document، State مربوط به Document قبلی نباید ناخواسته به سند جدید نشت کند.
- داده‌های ذخیره‌شده باید از UI Layout مستقل بمانند.
- Session Persistence نباید به معنی نگهداری بی‌نهایت همه صفحات در حافظه باشد.
- Lazy Mounting، Virtualization و Cleanup برای Viewerهای سنگین حفظ شوند.

---

# 11. Background Jobs، Results و Performance

## 11.1. جداسازی Job از صفحه

پردازش سنگین باید در Rust/backend/job service موجود اجرا شود و به Mounted بودن کامپوننت وابسته نباشد.

UI باید بتواند:

- Job را آغاز کند.
- وضعیت واقعی آن را نمایش دهد.
- در صورت پشتیبانی، آن را Cancel یا Retry کند.
- پس از جابه‌جایی Workspace همچنان آن را مشاهده کند.
- Result را به Document/Analysis Run مربوط کند.

## 11.2. مدیریت حافظه و Viewer

- از Mount کردن هم‌زمان چند WSI Viewer سنگین اجتناب شود، مگر برای قابلیت Compare واقعی.
- حفظ Session با نگهداری بی‌دلیل تمام صفحات در حافظه اشتباه گرفته نشود.
- Cleanup منابع GPU/CPU و Subscriptionها بررسی شود.
- Viewer، Layerها و Results از یک مدل داده سازگار استفاده کنند.
- عملکرد Batch و WSI با تغییرات Navigation افت نکند.

## 11.3. Failure UX

خطا باید شامل این موارد باشد:

- چه عملیاتی شکست خورده؟
- روی کدام ورودی؟
- کدام مرحله؟
- علت قابل‌فهم، در صورت وجود.
- امکان Retry یا اصلاح، در صورت پشتیبانی.
- جزئیات فنی قابل گسترش برای کاربر متخصص.

خطاهای داخلی نباید به پیام عمومی «Something went wrong» محدود شوند، مگر اینکه جزئیات در سطح امن و قابل‌نمایش نباشند.

---

# 12. Visual Design و Interaction Rules

## 12.1. سلسله‌مراتب بصری

- اولویت اول: Document/Canvas.
- اولویت دوم: Context و Toolهای مرتبط.
- اولویت سوم: Results و وضعیت عملیات.
- اولویت چهارم: ابزارهای مدیریتی و کم‌کاربرد.

## 12.2. Spacing و Density

- تراکم اطلاعات در محیط تخصصی باید کنترل‌شده باشد؛ فضای خالی بیش‌ازحد، اطلاعات مهم را از دید دور نکند.
- فاصله‌ها، ارتفاع Toolbar، اندازه آیکون‌ها و الگوی Tab در کل محصول هماهنگ باشند.
- Labelها در جای لازم نمایش داده شوند؛ Icon-only بدون Tooltip و Label دسترس‌پذیر نباشد.

## 12.3. رنگ و Status

رنگ فقط برای انتقال معنا به‌کار رود:

- Active / Selected
- Success / Completed
- Warning
- Error / Failed
- Running / Processing

از استفاده تزئینی و بیش‌ازحد رنگ‌های وضعیت جلوگیری شود. حالت‌ها باید علاوه بر رنگ، Label یا Icon قابل‌فهم داشته باشند.

## 12.4. Empty States

هر محیط خالی باید به کاربر بگوید:

- اکنون کجاست؟
- چه چیزی می‌تواند اینجا انجام دهد؟
- اولین اقدام مناسب چیست؟
- چه فرمت یا داده‌ای پذیرفته می‌شود؟

Empty State نباید فقط یک تصویر تزئینی باشد.

## 12.5. Loading States

- عملیات طولانی با Job Status واقعی نمایش داده شوند.
- برای بارگذاری معمولی از Skeleton یا Progress Indicator مناسب استفاده شود.
- UI تا حد امکان Responsive باقی بماند.

## 12.6. Accessibility و Keyboard

- Focus State روشن باشد.
- Navigation با Keyboard امکان‌پذیر باشد.
- Contrast کافی رعایت شود.
- Tooltip تنها راه فهمیدن معنای یک Control نباشد.
- Shortcutها و Tab Order منظم باشند.

---

# 13. ملاحظات پزشکی، علمی و حریم خصوصی

TissueAI یک ابزار حوزه پزشکی/پژوهشی است. رابط باید مرزهای زیر را روشن نگه دارد:

- AI-generated result با Human-verified finding یکسان نیست.
- Detection/Segmentation خروجی پردازش است، نه لزوماً تشخیص بالینی.
- وضعیت تأیید، رد، نیازمند بازبینی و نهایی‌شدن باید واضح باشد، اگر این Workflow وجود دارد.
- منشأ نتیجه، مدل و پارامترها تا حد امکان ثبت شوند.
- تصاویر یا اطلاعات حساس نباید بدون اطلاع کاربر به Provider ابری ارسال شوند.
- Local و Cloud Runtime باید به‌وضوح از هم قابل تشخیص باشند.
- در عملیات Cloud، داده‌ای که ارسال می‌شود و مقصد آن باید قابل فهم باشد.
- هیچ تغییری نباید به‌طور ضمنی داده اصلی تصویر را بازنویسی کند؛ عملیات destructive باید تأیید و امکان بازیابی داشته باشد.
- Auditability و Reproducibility در عملیات پژوهشی و بالینی مهم‌اند.
- ظاهر حرفه‌ای به معنی اعتبارسنجی بالینی یا مجوز تشخیصی نیست؛ UI نباید چنین ادعایی القا کند.

---

# 14. مهاجرت و پیاده‌سازی مرحله‌ای

## Phase 0 — Repository & Feature Audit

**هیچ تغییری در کد انجام نشود تا Feature Inventory اولیه آماده شود.**

Agent باید همه موارد زیر را استخراج کند:

- تمام Routeها و صفحات.
- تمام Componentهای اصلی مرتبط با Featureها.
- تمام Sidebarها، منوها و Toolbarها.
- تمام Modalها، Dialogها، Drawerها و Tabها.
- تمام Context Menuها و Keyboard Shortcuts.
- تمام عملیات کاربردی و Action Handlerها.
- تمام Viewerها و ابزارهای تصویر.
- تمام مسیرهای Model/LLM/MCP.
- تمام مسیرهای Import/Export/Save.
- تمام Background Jobها و ارتباط Frontend/Backend.
- تمام امکانات 3D و Learning.
- هر قابلیت پنهان یا در دسترس از مسیر فرعی.

خروجی این فاز:

1. `TISSUEAI_FEATURE_INVENTORY.md`
2. `TISSUEAI_CURRENT_INFORMATION_ARCHITECTURE.md`
3. `TISSUEAI_FEATURE_PRESERVATION_MATRIX.md`
4. نمودار Route/Component/Context.

## Phase 1 — Navigation & Shell

- گروه‌بندی مجدد Navigation.
- ساخت/اصلاح Application Shell مشترک.
- حفظ تمام مقصدهای موجود.
- Redirect/Route Alias برای URLهای قدیمی در صورت تغییر.
- جلوگیری از Duplicate Entryهای مفهومی.
- حفظ وضعیت Collapse/Expand و Workspace جاری.

## Phase 2 — Context & Document Model

- مشخص‌کردن Active Workspace و Active Document.
- یکپارچه‌سازی Context بین پنل‌های مرتبط.
- تفکیک Document و Tool Window.
- حفظ Session State بدون نگهداری بی‌دلیل همه صفحات در حافظه.

## Phase 3 — Slide Workbench

- استفاده مجدد از Viewer فعلی.
- گروه‌بندی Toolها در Workbench.
- Contextual Inspector.
- Results/History مشترک تا حد امکان.
- حفظ تمام قابلیت‌ها و پارامترهای ابزارها.

## Phase 4 — Commands، Jobs و AI Context

- Command Registry واحد.
- Command Palette قابل جست‌وجو.
- هماهنگی Shortcutها.
- Job Manager مستقل از عمر صفحات.
- AI Assistant context-aware بدون ارسال ناخواسته داده.

## Phase 5 — Visual Polish & Validation

- اصلاح Density، Typography، Spacing و Statusها.
- Empty/Loading/Error States.
- Accessibility و Keyboard QA.
- تست Route، Feature Parity، Performance و Workflow.

Agent نباید صرفاً گزارش یا ماکاپ تحویل دهد. باید تغییرات عملی و قابل اجرا را در مخزن پیاده‌سازی کند، مگر اینکه مانع فنی واقعی وجود داشته باشد.

---

# 15. Feature Preservation Matrix — الزام اصلی ممیزی

پیش از تغییر، برای هر قابلیت یک ردیف در ماتریس ایجاد شود:

| Field | معنی |
|---|---|
| Feature ID | شناسه پایدار |
| Existing Name | نام فعلی در UI/Code |
| Existing Route / Entry Point | مسیر فعلی دسترسی |
| Source Component / Service | محل پیاده‌سازی |
| Current Behavior | عملکرد واقعی |
| Inputs / Outputs | ورودی و خروجی |
| Related Context | Case/Project/Slide/Model و غیره |
| Target Category | مقصد جدید |
| Target Entry Point | مسیر دسترسی جدید |
| Migration Type | Move / Nest / Alias / Merge Entry Points / Keep |
| Parity Test | روش اثبات حفظ عملکرد |
| Status | Not Started / In Progress / Verified / Blocked |

قواعد:

- هیچ ردیف موجودی بدون مقصد نماند.
- هیچ Feature بدون تست Parity به‌عنوان Migrated اعلام نشود.
- Merge Entry Points به‌معنی Merge یا حذف Engineهای مستقل نیست، مگر اینکه از نظر فنی واقعاً Duplicate و امن باشد.
- یک Feature می‌تواند از چند مسیر دسترسی داشته باشد، اما نباید چند پیاده‌سازی ناسازگار داشته باشد.
- تمام مسیرهای قدیمی باید یا فعال بمانند یا به مسیر جدید معتبر Redirect شوند.

---

# 16. معیارهای پذیرش (Acceptance Criteria)

بازطراحی زمانی قابل‌قبول است که موارد زیر برقرار باشند.

## 16.1. Feature Parity

- تمام قابلیت‌های قبل از بازطراحی در Matrix موجود باشند.
- برای تمام قابلیت‌ها Entry Point جدید یا حفظ‌شده وجود داشته باشد.
- هیچ دکمه یا لینکی صرفاً برای پرکردن UI ساخته نشده باشد.
- تمام عملیات قبلی همچنان عمل کنند.
- فرمت‌های Import/Export قبلی حفظ شده باشند.

## 16.2. Navigation

- کاربر بتواند Workspace فعال را تشخیص دهد.
- ابزارهای هم‌خانواده در گروه‌های مشخص باشند.
- ابزارهای کم‌کاربرد حذف نشده و در مسیر مناسب قابل کشف باشند.
- Routeهای قدیمی شکسته نشده باشند.
- Active State و Breadcrumb با Route/Context واقعی هماهنگ باشند.

## 16.3. Workflow

سناریوهای زیر باید قابل اجرا باشند، در صورت وجود قابلیت مربوطه:

1. بازکردن یک Image/WSI به‌صورت Standalone و اجرای یک تحلیل.
2. بازکردن Case و ورود به Slide Workbench.
3. انتخاب دو Slide و استفاده از قابلیت Compare در صورت وجود.
4. اجرای Detection/Segmentation و مشاهده نتیجه روی همان Canvas.
5. جابه‌جایی بین Toolها بدون Reset غیرضروری Viewer State.
6. نصب/انتخاب مدل از یک Model Library واحد.
7. اجرای Batch و مشاهده Job بعد از خروج از صفحه.
8. بازگشت به Workspace و بازیابی Context مورد انتظار.
9. اجرای Training/Validation در صورت وجود.
10. بازکردن ابزارهای 3D و Learning بدون اختلال در سایر Workspaces.

## 16.4. کیفیت فنی

- TypeScript Build موفق.
- Lint/Typecheck موفق، در صورت وجود.
- Test Suiteهای مرتبط موفق.
- Tauri Build یا Check موفق، در صورت امکان محیط.
- عدم ایجاد خطای Console جدید در مسیرهای اصلی.
- عدم افزایش بی‌دلیل Memory و Mount شدن Viewerهای سنگین.
- حفظ اجرای Background Jobها.
- عدم ایجاد Circular Dependency جدید.

## 16.5. کیفیت UX

- نام‌گذاری روشن و ثابت.
- تفاوت Workspace، Document و Tool برای کاربر قابل درک باشد.
- Context جاری همیشه مشخص باشد.
- تنظیمات Advanced از دید کاربر متخصص حذف نشده باشند.
- دکمه‌های اصلی عملیات در جای قابل پیش‌بینی قرار داشته باشند.
- Empty/Loading/Error Stateها اطلاعات کاربردی داشته باشند.

---

# 17. تست‌های پیشنهادی

## 17.1. Navigation Tests

- تمام Routeها قابل بازشدن باشند.
- تمام Linkهای Sidebar مقصد معتبر داشته باشند.
- Deep Linkهای قبلی Redirect صحیح داشته باشند.
- Active Item در Reload و Back/Forward درست بماند.

## 17.2. Context Tests

- تغییر Slide، Context پنل‌ها را درست به‌روزرسانی کند.
- انتخاب ROI بین پنل‌ها هماهنگ باشد.
- تغییر Workspace باعث نشت Context قبلی نشود.
- بستن Document رفتار مشخص و امن داشته باشد.

## 17.3. Workflow Tests

- ورودی نامعتبر قبل از Run تشخیص داده شود.
- عملیات Run همان Backend قبلی را اجرا کند.
- خروجی به Document و Analysis Run درست متصل شود.
- Save/Export قابل انجام باشد.

## 17.4. Job Tests

- Job در حین Navigation ادامه یابد.
- Progress واقعی نمایش داده شود.
- Failed و Cancelled از Completed قابل تشخیص باشند.
- خروجی Job پس از برگشت به Workspace قابل دسترسی باشد.

## 17.5. Visual QA

حداقل عرض‌های نمایشگر متداول دسکتاپ بررسی شوند. پنل‌ها نباید Canvas را غیرقابل استفاده کنند. در رزولوشن پایین، پنل‌ها باید Collapse یا به Tab تبدیل شوند. حالت Full Screen برای Viewer در صورت پشتیبانی حفظ شود.

---

# 18. Anti-patternهایی که باید از آن‌ها اجتناب شود

1. تبدیل هر قابلیت جدید به یک Route سطح اول در Sidebar.
2. ساخت یک Viewer جدید برای هر Tool.
3. ساخت چند Model Library یا چند ROI Manager مستقل.
4. نمایش هم‌زمان تمام تنظیمات و پارامترهای تخصصی.
5. مخلوط‌کردن Clinical، Research، AI Infrastructure و Learning در یک فهرست نامتمایز.
6. وابسته‌کردن Job طولانی به Mounted بودن Page.
7. ساخت Docking System پیچیده از صفر بدون نیاز واقعی.
8. اضافه‌کردن Dependencyهای سنگین صرفاً برای شباهت به Visual Studio.
9. تغییر Data Model یا ذخیره‌سازی بدون مهاجرت و تست.
10. حذف قابلیت برای خلوت‌کردن UI.
11. Placeholder یا دکمه بدون عملکرد.
12. نمایش Fake Progress یا وضعیت ساختگی.
13. ارسال ناخواسته تصویر یا اطلاعات حساس به سرویس ابری.
14. بازنویسی کل UI پیش از تهیه Feature Inventory.
15. ادعای حفظ کامل قابلیت‌ها بدون اجرای Feature Parity Test.

---

# 19. تحویل‌دادنی‌های نهایی Agent

Agent باید علاوه بر تغییر کد، این گزارش‌ها را در Repository تحویل دهد:

1. `TISSUEAI_FEATURE_INVENTORY.md`
2. `TISSUEAI_CURRENT_INFORMATION_ARCHITECTURE.md`
3. `TISSUEAI_FEATURE_PRESERVATION_MATRIX.md`
4. `TISSUEAI_TARGET_INFORMATION_ARCHITECTURE.md`
5. `TISSUEAI_WORKFLOW_MAP.md`
6. `TISSUEAI_REDESIGN_IMPLEMENTATION_REPORT.md`

گزارش نهایی باید شامل موارد زیر باشد:

- چه ساختاری قبل از تغییر وجود داشت.
- چه تغییراتی انجام شد و چرا.
- هر قابلیت قبلی اکنون از کجا قابل دسترسی است.
- کدام Routeها Alias/Redirect شده‌اند.
- کدام کامپوننت‌ها Reuse یا Consolidate شده‌اند.
- کدام موارد هنوز Blocked هستند و دلیل آن چیست.
- تست‌های اجراشده و نتیجه واقعی آن‌ها.
- مشکلاتی که به دلیل نبود محیط اجرا یا داده واقعی قابل تست نبودند.

---

# 20. تصمیم معماری نهایی

جهت پیشنهادی TissueAI:

**A workspace-centric, IDE-style, context-aware digital pathology workbench with a document-oriented central canvas, reusable dockable tool panels, a unified command model, shared domain services, and workflow-based navigation.**

به فارسی:

**یک Workbench تخصصی پاتولوژی دیجیتال با محیط‌های کاری هدف‌محور، پوسته ثابت، سند/تصویر مرکزی، پنل‌های ابزار وابسته به Context، سیستم فرمان یکپارچه و سرویس‌های مشترک.**

این تصمیم باید باعث شود امکانات بیشتر، به معنی آشفتگی بیشتر نباشد. هر قابلیت جدید باید به یکی از Workspaceها، Documents، Tools، Commands یا Platform Services موجود متصل شود؛ نه اینکه بدون منطق به Sidebar اضافه شود.

---

# 21. منابع مرجع برای الگوهای طراحی

این منابع برای مطالعه اصول طراحی و معماری‌اند؛ Agent نباید کتابخانه یا پیاده‌سازی آن‌ها را بدون بررسی Stack پروژه کپی کند.

- Microsoft — Visual Studio interaction patterns: https://learn.microsoft.com/en-us/visualstudio/extensibility/ux-guidelines/interaction-patterns-for-visual-studio?view=visualstudio
- Microsoft — Visual Studio extensibility: https://learn.microsoft.com/en-us/visualstudio/extensibility/visualstudio-extensibility/overview/what-is-vs-extensibility?view=visualstudio
- napari — Architecture guide: https://napari.org/dev/developers/architecture/index.html
- napari — Quickstart and viewer concepts: https://napari.org/stable/getting_started/quick_start.html
- QuPath — Projects: https://qupath.readthedocs.io/en/stable/docs/tutorials/projects.html
- QuPath — First steps: https://qupath.readthedocs.io/en/latest/docs/starting/first_steps.html
- CellProfiler — Tutorials: https://cellprofiler.org/tutorials
- Cellular Imaging Facility, University of Lausanne — Supported software: https://cif.unil.ch/software/

---

**پایان سند**
