KNOWME Studio — Start Project Pro Refresh
=========================================

Այս փաթեթը թարմացնում է միայն գոյություն ունեցող Start Project route-ը և դրա հետ
կապված cache-busting հղումը։ Նոր CSS կամ JavaScript ֆայլ չի ստեղծվում։

Փոխարինվող ֆայլերը՝

1. app.py
2. templates/base.html
3. templates/start-project.html
4. static/script.js
5. static/start-project-ai-builder.css
6. static/js/start_project_ai_builder.js
7. static/js/start_project_3d.js

Ինչ է փոխվել
------------

- AI model selector-ը տեղափոխվել է AI Chat վահանակի վերևը։ Model ID-ներն ու
  GLB մոդելների անունները/ուղիները չեն փոխվել։
- Preview-ի domain դաշտից առաջ եղած երեք գունավոր browser կետերը հեռացվել են։
- Նախկին route-specific pointer light-ը տեղափոխվել է արդեն գոյություն ունեցող
  start_project_ai_builder.js ֆայլի մեջ։ Դրան ավելացվել է մեղմ pointer-water
  lens՝ շարժման արագությունից կախված ուժգնությամբ։
- Տեքստի reveal-ը այլևս կախված չէ հին 4-step wizard-ի տարրերից։ Start Project
  route-ն ունի իր IntersectionObserver-ը։ Եթե JS-ը կամ observer-ը հասանելի չէ,
  էջի բովանդակությունը մնում է տեսանելի։
- Three.js տեսարանի առկա գալակտիկան, սև խոռոչը, orbit/zoom կառավարման մեխանիզմները
  պահպանվել են։ Ավելացվել է միայն փոքր, մեղմ mouse parallax և լուսային շնչառական
  փոփոխություն։ Touch սարքերում page scroll-ը չի արգելափակվում։
- AI preview-ի վեբ-կայքի նախադիտումը ստացել է մեղմ hover/focus micro-interactions։
- VORTEX-ի պատրաստվող starter HTML-ը սերվերում անցնում է allow-list parser-ով.
  արգելվում են script-եր, event-handler ատրիբուտներ, արտաքին ակտիվ ռեսուրսներ,
  form/iframe/object/embed տարրեր և վտանգավոր CSS կառուցվածքներ։
- Անվտանգության գործող CSP, CSRF, Turnstile, rate-limit և admin-only package
  հոսքերը պահպանվել են։ Admin package-ը շարունակում է լինել միայն ադմինի համար։

Տեղադրում
---------

1. Պահուստավորեք գործող նախագիծը։
2. ZIP-ը բացեք `knowme-flask` նախագծի գլխավոր պանակում՝ պահպանելով ներսի
   պանակային կառուցվածքը։
3. Թույլ տվեք փոխարինել միայն վերևում նշված 7 ֆայլերը։
4. Վերագործարկեք Flask-ը և բրաուզերում կատարեք Ctrl+F5։
5. Ստուգեք Start Project-ը desktop, tablet և phone չափերով։

Տվյալների բազայի migration այս կոնկրետ տեսողական/անվտանգության թարմացման համար
չի պահանջվում։ Փաթեթը ենթադրում է, որ նախորդ VORTEX տարբերակի `ai_blueprint`
դաշտը և project package route-ը արդեն տեղադրված են։

Անվտանգության/փորձարկման նշումներ
--------------------------------

- `.env`, API բանալիներ, `.git`, virtual environment, database dump և օգտատիրոջ
  uploads այս փաթեթում չկան։
- AI preview-ն անվտանգ sandbox-ված static starter է։ Այն չի գործարկում AI-ի
  վերադարձած JavaScript և ինքնին production backend չի ստեղծում։
- Python compileall, JavaScript syntax checks, Jinja parse և CSS parse անցել են։
  Safe HTML parser-ը փորձարկվել է ընդունելի static HTML-ի և script/external CSS/
  external image payload-ների մերժման օրինակներով։
- Flask integration/browser live test-ը հնարավոր չի եղել կատարել այս
  validation միջավայրում, քանի որ այնտեղ Flask dependency-ն տեղադրված չէ։
  Իրական AI provider/API կանչ չի կատարվել։
