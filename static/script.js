/** @typedef {{render: (selector: string, options: Record<string, unknown>) => string | number, getResponse: (id: string) => string, reset: (id: string) => void}} KnowmeTurnstileApi */
/** @type {Window & {turnstile?: KnowmeTurnstileApi}} */
const knowmeWindow = window;
/** @type {Navigator & {deviceMemory?: number, connection?: {saveData?: boolean}}} */
const knowmeNavigator = navigator;

/* =========================================================
   CLOUDFLARE TURNSTILE — EXPLICIT WIDGET LIFECYCLE
   The API script calls knowmeTurnstileOnload after it loads.
   Start Project is rendered lazily when its final step is visible.
========================================================= */
(function initKnowmeTurnstileBridge() {
    "use strict";

    window.renderKnowmeTurnstile = function (container) {
        if (!container || container.dataset.turnstileWidgetId) return;

        if (!knowmeWindow.turnstile || typeof knowmeWindow.turnstile.render !== "function") {
            container.dataset.turnstilePending = "true";
            return;
        }

        const sitekey = container.dataset.turnstileSitekey;
        const action = container.dataset.turnstileAction;
        if (!sitekey || !action || !container.id) return;

        try {
            const widgetId = knowmeWindow.turnstile.render(`#${container.id}`, {
                sitekey,
                action,
                theme: container.dataset.turnstileTheme || "auto",
                size: container.dataset.turnstileSize || "normal",
                appearance: "interaction-only",
                "refresh-expired": "auto"
            });

            container.dataset.turnstileWidgetId = String(widgetId);
            delete container.dataset.turnstilePending;
        } catch (error) {
            console.error("[KNOWME] Turnstile widget could not be rendered.", error);
        }
    };

    window.getKnowmeTurnstileToken = function (container) {
        if (!container) return "";
        const widgetId = container.dataset.turnstileWidgetId;
        if (widgetId && knowmeWindow.turnstile && typeof knowmeWindow.turnstile.getResponse === "function") {
            return knowmeWindow.turnstile.getResponse(widgetId) || "";
        }
        return container.querySelector('input[name="cf-turnstile-response"]')?.value || "";
    };

    window.resetKnowmeTurnstile = function (container) {
        if (!container) return;
        const widgetId = container.dataset.turnstileWidgetId;
        if (widgetId && knowmeWindow.turnstile && typeof knowmeWindow.turnstile.reset === "function") {
            knowmeWindow.turnstile.reset(widgetId);
        }
    };

    window.knowmeTurnstileOnload = function () {
        document.querySelectorAll("[data-turnstile-container]").forEach((container) => {
            const isLazy = container.dataset.turnstileLazy === "true";
            const shouldRenderNow = !isLazy || container.dataset.turnstilePending === "true";
            if (shouldRenderNow) window.renderKnowmeTurnstile(container);
        });
    };
})();

/* Adaptive quality controller shared by the existing Three.js scenes. It
 * starts from conservative hardware/rendering hints, then adjusts from actual
 * frame pacing and renderer submission time with a long hysteresis window. */
(function initKnowmeGraphicsQuality() {
    "use strict";
    if (window.KnowmeGraphicsQuality) return;

    const profiles = {
        high: { mobileDpr: 1.05, desktopDpr: 1.5, maxFrameIntervalMs: 0 },
        medium: { mobileDpr: 0.92, desktopDpr: 1.25, maxFrameIntervalMs: 0 },
        low: { mobileDpr: 0.75, desktopDpr: 0.9, maxFrameIntervalMs: 1000 / 30 }
    };

    const initialTier = (renderer, mobile) => {
        const cores = Math.max(0, Number(navigator.hardwareConcurrency) || 0);
        const memory = Math.max(0, Number(knowmeNavigator.deviceMemory) || 0);
        const pixelRatio = Math.max(1, Number(window.devicePixelRatio) || 1);
        const pixelLoad = Math.max(1, window.innerWidth || 1)
            * Math.max(1, window.innerHeight || 1) * pixelRatio * pixelRatio;
        const maxTexture = Number(renderer?.capabilities?.maxTextureSize) || 0;
        if ((cores > 0 && cores <= 2) || (memory > 0 && memory <= 2)
            || maxTexture > 0 && maxTexture < 4096 || pixelLoad > 18_000_000) return "low";
        if ((cores > 0 && cores <= 4) || (memory > 0 && memory <= 4)
            || maxTexture > 0 && maxTexture < 8192 || mobile || pixelLoad > 10_000_000) return "medium";
        return "high";
    };

    window.KnowmeGraphicsQuality = {
        create(renderer, options = {}) {
            const mobile = Boolean(window.matchMedia?.("(pointer: coarse)").matches
                || window.matchMedia?.("(max-width: 700px)").matches);
            let tier = initialTier(renderer, mobile);
            let lastEvaluation = performance.now();
            let lastTierChange = lastEvaluation;
            let frameEma = 0;
            let renderEma = 0;
            let measuredFrames = 0;
            let slowFrames = 0;
            let stableFrames = 0;
            let frameSamples = 0;
            let largestFrameGap = 0;
            const state = {
                get tier() { return tier; },
                get profile() { return profiles[tier]; },
                get frameIntervalMs() { return profiles[tier].maxFrameIntervalMs; },
                render(scene, camera, frameTimeMs, now) {
                    largestFrameGap = Math.max(largestFrameGap, Number(frameTimeMs) || 0);
                    frameSamples += 1;
                    if (frameSamples < 4) {
                        const renderStart = performance.now();
                        renderer.render(scene, camera);
                        window.KnowmePerformance?.sample(
                            renderer, scene, frameTimeMs, performance.now() - renderStart, tier
                        );
                        return;
                    }
                    const observedFrameMs = largestFrameGap;
                    frameSamples = 0;
                    largestFrameGap = 0;
                    const renderStart = performance.now();
                    renderer.render(scene, camera);
                    const renderTimeMs = performance.now() - renderStart;
                    window.KnowmePerformance?.sample(renderer, scene, observedFrameMs, renderTimeMs, tier);
                    state.sample(observedFrameMs, renderTimeMs, now);
                },
                refreshResolution() {
                    if (!renderer || renderer.isDisposed) return;
                    const canvas = renderer.domElement;
                    const bounds = canvas?.getBoundingClientRect?.();
                    const width = Math.max(1, Math.round(bounds?.width || canvas?.clientWidth || 1));
                    const height = Math.max(1, Math.round(bounds?.height || canvas?.clientHeight || 1));
                    const cap = mobile ? profiles[tier].mobileDpr : profiles[tier].desktopDpr;
                    renderer.setPixelRatio(Math.min(cap, Math.max(0.75, Number(window.devicePixelRatio) || 1)));
                    renderer.setSize(width, height, false);
                },
                sample(frameTimeMs, renderTimeMs, now = performance.now()) {
                    if (!Number.isFinite(frameTimeMs) || frameTimeMs <= 0
                        || !Number.isFinite(renderTimeMs) || renderTimeMs < 0) return false;
                    frameEma = measuredFrames ? frameEma * 0.88 + frameTimeMs * 0.12 : frameTimeMs;
                    renderEma = measuredFrames ? renderEma * 0.88 + renderTimeMs * 0.12 : renderTimeMs;
                    measuredFrames += 1;
                    if (tier === "low") {
                        if (renderTimeMs <= 5.5) stableFrames += 1;
                        else stableFrames = 0;
                    } else if (frameTimeMs > 25 || renderTimeMs > 18) {
                        slowFrames += 1;
                    } else if (frameTimeMs < 20 && renderTimeMs < 12) {
                        stableFrames += 1;
                    }
                    if (now - lastEvaluation < 3000 || measuredFrames < 15) return false;

                    const sampleCount = Math.max(1, measuredFrames);
                    const slowRatio = slowFrames / sampleCount;
                    const stableRatio = stableFrames / sampleCount;
                    if (renderer?.domElement?.dataset) {
                        renderer.domElement.dataset.knowmeFrameMs = frameEma.toFixed(1);
                        renderer.domElement.dataset.knowmeRenderMs = renderEma.toFixed(1);
                    }
                    let nextTier = tier;
                    if (tier !== "low" && now - lastTierChange > 7000 && slowRatio >= 0.28) {
                        nextTier = tier === "high" ? "medium" : "low";
                    } else if (tier === "low" && now - lastTierChange > 18000
                        && measuredFrames >= 18 && stableRatio >= 0.92 && renderEma < 5.5) {
                        nextTier = "medium";
                    } else if (tier === "medium" && now - lastTierChange > 18000
                        && measuredFrames >= 40 && stableRatio >= 0.92 && frameEma < 18 && renderEma < 9) {
                        nextTier = "high";
                    }

                    lastEvaluation = now;
                    measuredFrames = 0;
                    slowFrames = 0;
                    stableFrames = 0;
                    if (nextTier === tier) return false;
                    const previousTier = tier;
                    tier = nextTier;
                    lastTierChange = now;
                    state.refreshResolution();
                    renderer?.domElement?.setAttribute?.("data-knowme-quality", tier);
                    if (typeof options.onChange === "function") options.onChange(tier, previousTier);
                    return true;
                }
            };
            renderer?.domElement?.setAttribute?.("data-knowme-quality", tier);
            state.refreshResolution();
            return state;
        }
    };
})();

/* Local-only WebGL telemetry. It never sends metrics to the server. Texture
 * memory is an estimate based on source dimensions and may differ from GPU use. */
(function initKnowmePerformanceMetrics() {
    "use strict";
    if (window.KnowmePerformance) return;
    const records = new WeakMap();
    const latestSnapshots = new Map();
    let rendererSequence = 0;

    function deviceClass() {
        const width = Math.max(1, window.innerWidth || 1);
        const coarse = window.matchMedia?.("(pointer: coarse)").matches ?? false;
        if (width <= 700 && coarse) return "phone";
        if (width <= 1024) return "tablet";
        return "desktop";
    }

    function estimateTextureBytes(scene) {
        if (!scene?.traverse) return 0;
        const seen = new Set();
        let bytes = 0;
        const textureKeys = [
            "map", "alphaMap", "aoMap", "bumpMap", "displacementMap", "emissiveMap",
            "envMap", "lightMap", "metalnessMap", "normalMap", "roughnessMap",
            "clearcoatMap", "clearcoatNormalMap", "clearcoatRoughnessMap", "iridescenceMap",
            "sheenColorMap", "sheenRoughnessMap", "specularColorMap", "specularIntensityMap",
            "transmissionMap", "thicknessMap", "gradientMap"
        ];
        scene.traverse((object) => {
            const materials = Array.isArray(object.material)
                ? object.material
                : (object.material ? [object.material] : []);
            materials.forEach((material) => {
                if (!material) return;
                textureKeys.forEach((key) => {
                    const texture = material[key];
                    if (!texture?.isTexture || seen.has(texture)) return;
                    seen.add(texture);
                    const image = texture.image || texture.source?.data;
                    const width = Number(image?.videoWidth || image?.naturalWidth || image?.width || 0);
                    const height = Number(image?.videoHeight || image?.naturalHeight || image?.height || 0);
                    if (width > 0 && height > 0) {
                        // RGBA8 estimate plus typical mipmap overhead when enabled.
                        bytes += width * height * 4 * (texture.generateMipmaps ? 1.333 : 1);
                    }
                });
            });
        });
        return Math.round(bytes);
    }

    function snapshotFor(renderer) {
        const canvas = renderer?.domElement;
        if (!canvas) return null;
        const record = records.get(renderer);
        return record ? { ...record.snapshot } : null;
    }

    window.KnowmePerformance = {
        sample(renderer, scene, frameTimeMs, renderTimeMs, qualityTier) {
            if (!renderer?.info || !renderer.domElement) return;
            const canvas = renderer.domElement;
            const now = performance.now();
            let record = records.get(renderer);
            if (!record) {
                record = {
                    frames: 0, frameEma: 0, renderEma: 0, droppedFrames: 0,
                    lastTextureEstimate: 0, lastTextureAt: 0, lastPublishAt: 0,
                    key: canvas.id || `webgl-${++rendererSequence}`,
                    snapshot: {}
                };
                records.set(renderer, record);
            }
            const frameMs = Number(frameTimeMs) || 0;
            const renderMs = Number(renderTimeMs) || 0;
            const targetHz = Math.max(30, Math.min(144,
                Number(window.KnowmeHomePerformance?.displayFps) || 60));
            const targetFrameMs = 1000 / targetHz;
            record.frames += 1;
            record.frameEma = record.frames === 1 ? frameMs : record.frameEma * 0.9 + frameMs * 0.1;
            record.renderEma = record.frames === 1 ? renderMs : record.renderEma * 0.9 + renderMs * 0.1;
            if (frameMs > targetFrameMs * 1.35) {
                record.droppedFrames += Math.max(1, Math.floor(frameMs / targetFrameMs) - 1);
            }
            if (now - record.lastTextureAt >= 5000) {
                record.lastTextureEstimate = estimateTextureBytes(scene);
                record.lastTextureAt = now;
            }
            if (now - record.lastPublishAt < 1000) return;
            record.lastPublishAt = now;
            const info = renderer.info;
            const canvasWidth = canvas.width || 0;
            const canvasHeight = canvas.height || 0;
            const dpr = Math.max(0.5, Number(window.devicePixelRatio) || 1);
            record.snapshot = {
                deviceClass: deviceClass(),
                hardwareConcurrency: Number(navigator.hardwareConcurrency) || null,
                deviceMemoryGB: Number(knowmeNavigator.deviceMemory) || null,
                qualityTier: qualityTier || canvas.dataset.knowmeQuality || "unknown",
                drawCalls: Number(info.render?.calls) || 0,
                triangles: Number(info.render?.triangles) || 0,
                geometries: Number(info.memory?.geometries) || 0,
                textures: Number(info.memory?.textures) || 0,
                estimatedTextureMemoryMB: Number((record.lastTextureEstimate / 1048576).toFixed(2)),
                averageFrameTimeMs: Number(record.frameEma.toFixed(2)),
                averageRenderTimeMs: Number(record.renderEma.toFixed(2)),
                renderTimeKind: "cpu-command-submission-estimate",
                estimatedFPS: record.frameEma > 0 ? Number((1000 / record.frameEma).toFixed(1)) : 0,
                frameDrops: record.droppedFrames,
                canvasPixels: canvasWidth * canvasHeight,
                cssPixels: Number(((canvas.clientWidth || 0) * (canvas.clientHeight || 0)).toFixed(0)),
                devicePixelRatio: dpr,
                sampledAt: new Date().toISOString()
            };
            canvas.dataset.knowmeDeviceClass = record.snapshot.deviceClass;
            canvas.dataset.knowmeDrawCalls = String(record.snapshot.drawCalls);
            canvas.dataset.knowmeTriangles = String(record.snapshot.triangles);
            canvas.dataset.knowmeTextureMemoryMb = String(record.snapshot.estimatedTextureMemoryMB);
            canvas.dataset.knowmeFrameDrops = String(record.snapshot.frameDrops);
            latestSnapshots.set(record.key, { ...record.snapshot, canvasId: canvas.id || null });
        },
        snapshot(renderer) {
            return renderer ? snapshotFor(renderer) : null;
        },
        all() {
            return Array.from(latestSnapshots.entries()).map(([renderer, metrics]) => ({ renderer, ...metrics }));
        },
        deviceClass
    };
})();

const translations = {

    /* =====================================================
       ENGLISH
    ===================================================== */

    en: {

        nav: {
            why: "Why KNOWME?",
            home: "Home",
            prices: "Prices",
            projects: "Projects",
            contact: "Contact",
            startProject: "Start Project"
        },



        whyKnowme: {

            brand: "KNOWME",
            tagline: "NOT JUST A WEBSITE.",
            label: "WHY KNOWME?",
            title: "More than a website. A complete digital system.",
            description: "I build websites as complete digital products: from interface and backend logic to data, security and deployment.",
            capabilitiesLabel: "CAPABILITIES",
            capabilitiesTitle: "What can KNOWME build?",
            card1Title: "Custom Websites",
            card1Text: "Modern responsive websites designed around the actual business.",
            card2Title: "Web Applications",
            card2Text: "Dynamic systems with routes, forms, authentication and business logic.",
            card3Title: "Backend Systems",
            card3Text: "Python and Flask applications connected to real databases and APIs.",
            card4Title: "Secure Architecture",
            card4Text: "Authentication, access control, validation and security configuration.",
            card5Title: "Database Solutions",
            card5Text: "Structured data with PostgreSQL and application-level integration.",
            card6Title: "Production Deployment",
            card6Text: "Real deployment workflows prepared for production environments.",
            mindsetLabel: "THE MINDSET",
            mindsetTitle: "Think. Design. Engineer. Secure. Launch.",
            mind1: "THINK",
            mind2: "DESIGN",
            mind3: "ENGINEER",
            mind4: "SECURE",
            mind5: "LAUNCH",
            finalLabel: "READY TO BUILD?",
            finalTitle: "Your idea can become a real product.",
            finalText: "Let's build something unique, useful and ready for real users.",
            finalButton: "Explore KNOWME"
        },

        /* =================================================
           HOME
        ================================================= */

        home: {

            title:
                "Modern Websites. Powerful Solutions.",

            description:
                "Fast, secure and modern websites built for businesses and professionals.",

            projects:
                "View Projects",

            contact:
                "Contact Me"
        },



        /* =================================================
           HOME PROCESS
        ================================================= */

        homeProcess: {
            badge: "HOW I BUILD",
            title: "From an idea to a real working product.",
            description: "A strong website is not only a beautiful screen. It is planning, clean interface design, reliable code, careful testing and a launch that is ready for real users.",
            strategy: "Strategy",
            design: "UI / UX",
            development: "Development",
            testing: "Testing",
            button: "Explore Service Options",
            step1Title: "Understand the Goal",
            step1Text: "I start with the business goal, audience and functionality the website actually needs.",
            step2Title: "Design the Experience",
            step2Text: "The structure is built around clear navigation, responsive layouts and a strong visual hierarchy.",
            step3Title: "Build the System",
            step3Text: "Frontend and backend code are connected into one maintainable application instead of isolated pieces.",
            step4Title: "Test & Launch",
            step4Text: "Mobile behavior, forms, routes and security basics are checked before the project goes live."
        },

        /* =================================================
           HOME TECHNOLOGY
        ================================================= */

        homeTech: {
            badge: "MODERN WEB DEVELOPMENT",
            title: "Frontend, backend and security working together.",
            description: "A professional web project is a system. The interface, server logic, data and security should support each other from the beginning.",
            frontendTitle: "Fast & Responsive UI",
            frontendText: "HTML, CSS and JavaScript create interfaces that adapt cleanly to desktop, tablet and mobile.",
            backendTitle: "Real Server Logic",
            backendText: "Flask and Python can power forms, authentication, APIs, business logic and dynamic pages.",
            databaseTitle: "Structured Data",
            databaseText: "Databases keep application data organized, searchable and ready for future growth.",
            securityTitle: "Security by Design",
            securityText: "Validation, authentication patterns, security headers and access control are considered as part of the application architecture.",
            appStatus: "● Flask application",
            codeFeature1: "Clean routes",
            codeFeature2: "Reusable templates",
            codeFeature3: "Secure backend",
            projectsButton: "See My Projects →"
        },

        /* =================================================
           HOME FINAL CTA
        ================================================= */

        homeFinal: {
            badge: "HAVE AN IDEA?",
            title: "Let's build something that works as good as it looks.",
            description: "Tell me what you need and we can choose the right structure, functionality and development approach.",
            prices: "View Prices",
            contact: "Start a Project"
        },
                 chat: {
            badge: "KNOWME INTELLIGENCE",
            title: "Meet KNOWME AI.",
            description: "Ask questions, explore ideas and discover what KNOWME Studio can build for you.",
            assistant: "AI Assistant",
            ready: "READY",
            welcome: "Hello! I am KNOWME AI. How can I help you today?",
            inputLabel: "Your message",
            placeholder: "Ask KNOWME AI anything...",
            send: "Send message",
            hint: "AI can make mistakes. Avoid sharing passwords or sensitive information.",
            providerNotice: "Messages are sent through OpenRouter to the selected model provider. Avoid sensitive information.",
            you: "YOU",
            thinking: "KNOWME AI is thinking...",
            error: "I couldn't get a response. Please try again.",
            securityError: "Secure chat token is missing. Refresh the page and try again.",
            turnstileRequired: "Complete the security verification before sending your message.",
            contextTooLarge: "This request is too large for the available AI context. Shorten the latest message and try again.",
            requestTooLarge: "This chat request is too large. Shorten the message or conversation and try again.",
            temporarilyBusy: "KNOWME AI is temporarily unavailable. Please try again shortly.",
            providerRateLimited: "The selected AI model is busy right now. Try again shortly or choose another model.",
            dailyLimit: "KNOWME AI's daily usage limit has been reached.",
            retryAfter: " Please try again in about {minutes} minutes.",
            rateLimited: "Too many chat requests. Please try again shortly."
        },

        /* =================================================
           PRICES
        ================================================= */

        prices: {

            title:
                "Website Prices",

            description:
                "Choose the package that fits your project. Every website is responsive, modern and built with attention to security.",

            disclaimer: "Prices may vary depending on project requirements, agreed terms, and applicable discounts.",


            /* STARTER */

            starterType:
                "STARTER",

            starterTitle:
                "Landing Page",

            starterPrice:
                "$50 USD",

            starterInfo:
                "Perfect for a personal brand, service or small business.",

            starterFeature1:
                "✓ 1-page website",

            starterFeature2:
                "✓ Modern responsive design",

            starterFeature3:
                "✓ Mobile-friendly layout",

            starterFeature4:
                "✓ Contact section",

            starterFeature5:
                "✓ Telegram / WhatsApp links",

            starterFeature6:
                "✓ Basic SEO setup",

            starterFeature7:
                "✓ Basic security setup",

            starterTime:
                "Development: 3–5 days",


            /* BUSINESS */

            recommended:
                "RECOMMENDED",

            businessType:
                "BUSINESS",

            businessTitle:
                "Business Website",

            businessPrice:
                "$100 USD",

            businessInfo:
                "A complete website for businesses that need a professional online presence.",

            businessFeature1:
                "✓ Multiple pages",

            businessFeature2:
                "✓ Premium responsive design",

            businessFeature3:
                "✓ Mobile optimization",

            businessFeature4:
                "✓ Contact form",

            businessFeature5:
                "✓ SEO optimization",

            businessFeature6:
                "✓ Security configuration",

            businessFeature7:
                "✓ Social media integration",

            businessFeature8:
                "✓ Basic animations",

            businessTime:
                "Development: 7–14 days",


            /* CUSTOM */

            customType:
                "CUSTOM",

            customTitle:
                "Custom Web Project",

            customPrice:
                "Negotiable",

            customInfo:
                "For projects that require backend, database or custom functionality.",

            customFeature1:
                "✓ Custom frontend",

            customFeature2:
                "✓ Flask backend",

            customFeature3:
                "✓ Database integration",

            customFeature4:
                "✓ Authentication",

            customFeature5:
                "✓ Admin panel",

            customFeature6:
                "✓ Custom API functionality",

            customFeature7:
                "✓ Advanced security",

            customFeature8:
                "✓ Deployment setup",

            customTime:
                "Development time depends on the project",


            /* BUTTONS */

            order:
                "Order Website",

            discuss:
                "Discuss Project",


            /* BOTTOM */

            noteTitle:
                "Need something different?",

            noteText:
                "Every project is different. Contact me and I will prepare a solution based on your requirements and budget.",

            noteButton:
                "Contact KNOWME Studio"
        },


        /* =================================================
           PROJECTS
        ================================================= */

        projects: {

            title:
                "My Projects",

            description:
                "Explore my web development projects, technologies and digital solutions.",

            live:
                "LIVE",

            development:
                "IN DEVELOPMENT",

            coming:
                "COMING SOON",

            releases:
                "RELEASES",

            huggingFaceReleases:
                "Hugging Face · Releases",

            viewAIReleases:
                "View KNOWME AI Releases",

            project1Text:
                "Modern multilingual commercial website with responsive design, animations, SEO and security configuration.",


            project2Title:
                "KNOWME Studio — Production",

            project2Text:
                "Live production website at knowme-studio.onrender.com with Flask backend, PostgreSQL, an admin dashboard and multilingual project workflows.",


            project3Title:
                "KNOWME AI",

            project3Text:
                "KNOWME AI desktop release and installer distribution. Explore the current Windows release and download details on Hugging Face.",


            publishedAt:
                "Published website",

            view:
                "View Live Website",


            ctaTitle:
                "Have a project in mind?",

            ctaText:
                "Let's turn your idea into a modern, fast and professional website.",

            ctaButton:
                "Start a Project"
        }

    },


    /* =====================================================
       RUSSIAN
    ===================================================== */

    ru: {

        nav: {
            why: "Почему KNOWME?",
            home: "Главная",
            prices: "Цены",
            projects: "Проекты",
            contact: "Контакты",
            startProject: "Начать проект"
        },



        whyKnowme: {

            brand: "KNOWME",
            tagline: "НЕ ПРОСТО САЙТ.",
            label: "ПОЧЕМУ KNOWME?",
            title: "Больше, чем сайт. Полноценная цифровая система.",
            description: "Я создаю сайты как полноценные цифровые продукты: от интерфейса и backend-логики до данных, безопасности и публикации.",
            capabilitiesLabel: "ВОЗМОЖНОСТИ",
            capabilitiesTitle: "Что может создать KNOWME?",
            card1Title: "Индивидуальные сайты",
            card1Text: "Современные адаптивные сайты, созданные вокруг реальных задач бизнеса.",
            card2Title: "Веб-приложения",
            card2Text: "Динамические системы с маршрутами, формами, аутентификацией и бизнес-логикой.",
            card3Title: "Backend-системы",
            card3Text: "Приложения на Python и Flask, подключённые к базам данных и API.",
            card4Title: "Безопасная архитектура",
            card4Text: "Аутентификация, контроль доступа, валидация и настройки безопасности.",
            card5Title: "Работа с базами данных",
            card5Text: "Структурированные данные с PostgreSQL и интеграцией на уровне приложения.",
            card6Title: "Production deployment",
            card6Text: "Рабочие процессы развёртывания, подготовленные для реальной среды.",
            mindsetLabel: "ПОДХОД",
            mindsetTitle: "Думать. Проектировать. Разрабатывать. Защищать. Запускать.",
            mind1: "ДУМАТЬ",
            mind2: "ПРОЕКТИРОВАТЬ",
            mind3: "РАЗРАБАТЫВАТЬ",
            mind4: "ЗАЩИЩАТЬ",
            mind5: "ЗАПУСКАТЬ",
            finalLabel: "ГОТОВЫ СОЗДАТЬ?",
            finalTitle: "Ваша идея может стать реальным продуктом.",
            finalText: "Давайте создадим что-то уникальное, полезное и готовое для реальных пользователей.",
            finalButton: "Открыть KNOWME"
        },

        /* =================================================
           HOME
        ================================================= */

        home: {

            title:
                "Современные сайты. Мощные решения.",

            description:
                "Быстрые, безопасные и современные сайты для бизнеса и профессионалов.",

            projects:
                "Смотреть проекты",

            contact:
                "Связаться"
        },



        /* =================================================
           HOME PROCESS
        ================================================= */

        homeProcess: {
            badge: "КАК Я СОЗДАЮ САЙТЫ",
            title: "От идеи до реально работающего продукта.",
            description: "Сильный сайт — это не только красивый экран. Это планирование, понятный интерфейс, надёжный код, тщательное тестирование и запуск, готовый для реальных пользователей.",
            strategy: "Стратегия",
            design: "UI / UX",
            development: "Разработка",
            testing: "Тестирование",
            button: "Посмотреть варианты услуг",
            step1Title: "Понять цель",
            step1Text: "Сначала я определяю цель бизнеса, аудиторию и функциональность, которая действительно нужна сайту.",
            step2Title: "Спроектировать интерфейс",
            step2Text: "Структура строится вокруг понятной навигации, адаптивного дизайна и сильной визуальной иерархии.",
            step3Title: "Создать систему",
            step3Text: "Frontend и backend объединяются в единое поддерживаемое приложение, а не в набор отдельных частей.",
            step4Title: "Протестировать и запустить",
            step4Text: "Перед публикацией проверяются мобильная версия, формы, маршруты и базовые настройки безопасности."
        },

        /* =================================================
           HOME TECHNOLOGY
        ================================================= */

        homeTech: {
            badge: "СОВРЕМЕННАЯ ВЕБ-РАЗРАБОТКА",
            title: "Frontend, backend и безопасность работают вместе.",
            description: "Профессиональный веб-проект — это система. Интерфейс, серверная логика, данные и безопасность должны поддерживать друг друга с самого начала.",
            frontendTitle: "Быстрый и адаптивный интерфейс",
            frontendText: "HTML, CSS и JavaScript создают интерфейсы, которые корректно работают на компьютерах, планшетах и телефонах.",
            backendTitle: "Настоящая серверная логика",
            backendText: "Flask и Python могут обрабатывать формы, аутентификацию, API, бизнес-логику и динамические страницы.",
            databaseTitle: "Структурированные данные",
            databaseText: "Базы данных помогают хранить информацию организованно, выполнять поиск и масштабировать проект в будущем.",
            securityTitle: "Безопасность в архитектуре",
            securityText: "Валидация, безопасная аутентификация, security headers и контроль доступа учитываются при построении приложения.",
            appStatus: "● Flask-приложение",
            codeFeature1: "Чистые маршруты",
            codeFeature2: "Повторно используемые шаблоны",
            codeFeature3: "Безопасный backend",
            projectsButton: "Посмотреть мои проекты →"
        },

        /* =================================================
           HOME FINAL CTA
        ================================================= */

        homeFinal: {
            badge: "ЕСТЬ ИДЕЯ?",
            title: "Давайте создадим проект, который не только хорошо выглядит, но и отлично работает.",
            description: "Расскажите, что вам нужно, и мы выберем подходящую структуру, функциональность и способ разработки.",
            prices: "Посмотреть цены",
            contact: "Начать проект"
        },
                 chat: {
            badge: "ИНТЕЛЛЕКТ KNOWME",
            title: "Знакомьтесь: KNOWME AI.",
            description: "Задавайте вопросы, исследуйте идеи и узнайте, что может создать KNOWME Studio.",
            assistant: "ИИ-помощник",
            ready: "ГОТОВ",
            welcome: "Здравствуйте! Я KNOWME AI. Чем могу вам помочь?",
            inputLabel: "Ваше сообщение",
            placeholder: "Задайте вопрос KNOWME AI...",
            send: "Отправить сообщение",
            hint: "ИИ может ошибаться. Не отправляйте пароли и конфиденциальную информацию.",
            providerNotice: "Сообщения через OpenRouter отправляются выбранному поставщику модели. Не отправляйте конфиденциальные данные.",
            you: "ВЫ",
            thinking: "KNOWME AI обрабатывает запрос...",
            error: "Не удалось получить ответ. Попробуйте ещё раз.",
            securityError: "Отсутствует защищённый токен чата. Обновите страницу и попробуйте снова.",
            turnstileRequired: "Пройдите проверку безопасности перед отправкой сообщения.",
            contextTooLarge: "Этот запрос слишком велик для доступного контекста ИИ. Сократите последнее сообщение и попробуйте снова.",
            requestTooLarge: "Запрос чата слишком велик. Сократите сообщение или историю и попробуйте снова.",
            temporarilyBusy: "KNOWME AI временно недоступен. Попробуйте ещё раз позже.",
            providerRateLimited: "Выбранная модель ИИ сейчас перегружена. Попробуйте позже или выберите другую модель.",
            dailyLimit: "Достигнут дневной лимит использования KNOWME AI.",
            retryAfter: " Попробуйте снова примерно через {minutes} мин.",
            rateLimited: "Слишком много запросов к чату. Попробуйте ещё раз позже."
        },
        /* =================================================
           PRICES
        ================================================= */

        prices: {

            title:
                "Цены на сайты",

            description:
                "Выберите пакет, который подходит вашему проекту. Каждый сайт создаётся современным, адаптивным и с учётом безопасности.",

            disclaimer: "Цены могут изменяться в зависимости от требований проекта, согласованных условий и предоставляемых скидок.",


            /* STARTER */

            starterType:
                "СТАРТ",

            starterTitle:
                "Лендинг",

            starterPrice:
                "18,310 RUB",

            starterInfo:
                "Подходит для личного бренда, услуг или небольшого бизнеса.",

            starterFeature1:
                "✓ Одностраничный сайт",

            starterFeature2:
                "✓ Современный адаптивный дизайн",

            starterFeature3:
                "✓ Оптимизация для мобильных устройств",

            starterFeature4:
                "✓ Раздел контактов",

            starterFeature5:
                "✓ Ссылки Telegram / WhatsApp",

            starterFeature6:
                "✓ Базовая SEO-настройка",

            starterFeature7:
                "✓ Базовая настройка безопасности",

            starterTime:
                "Разработка: 3–5 дней",


            /* BUSINESS */

            recommended:
                "РЕКОМЕНДУЕМ",

            businessType:
                "БИЗНЕС",

            businessTitle:
                "Бизнес-сайт",

            businessPrice:
                "34,330 RUB",

            businessInfo:
                "Полноценный сайт для бизнеса, которому необходимо профессиональное присутствие в интернете.",

            businessFeature1:
                "✓ Несколько страниц",

            businessFeature2:
                "✓ Премиальный адаптивный дизайн",

            businessFeature3:
                "✓ Оптимизация для мобильных устройств",

            businessFeature4:
                "✓ Контактная форма",

            businessFeature5:
                "✓ SEO-оптимизация",

            businessFeature6:
                "✓ Настройка безопасности",

            businessFeature7:
                "✓ Интеграция социальных сетей",

            businessFeature8:
                "✓ Базовые анимации",

            businessTime:
                "Разработка: 7–14 дней",


            /* CUSTOM */

            customType:
                "ИНДИВИДУАЛЬНЫЙ",

            customTitle:
                "Индивидуальный веб-проект",

            customPrice:
                "Договорная",

            customInfo:
                "Для проектов, которым необходим backend, база данных или специальный функционал.",

            customFeature1:
                "✓ Индивидуальный frontend",

            customFeature2:
                "✓ Flask backend",

            customFeature3:
                "✓ Интеграция базы данных",

            customFeature4:
                "✓ Аутентификация",

            customFeature5:
                "✓ Панель администратора",

            customFeature6:
                "✓ Индивидуальный API-функционал",

            customFeature7:
                "✓ Расширенная безопасность",

            customFeature8:
                "✓ Настройка публикации сайта",

            customTime:
                "Срок разработки зависит от проекта",


            order:
                "Заказать сайт",

            discuss:
                "Обсудить проект",


            noteTitle:
                "Нужно другое решение?",

            noteText:
                "Каждый проект индивидуален. Свяжитесь со мной, и я предложу решение с учётом ваших требований и бюджета.",

            noteButton:
                "Связаться с KNOWME Studio"
        },


        /* =================================================
           PROJECTS
        ================================================= */

        projects: {

            title:
                "Мои проекты",

            description:
                "Посмотрите мои проекты в области веб-разработки, используемые технологии и цифровые решения.",

            live:
                "ОПУБЛИКОВАН",

            development:
                "В РАЗРАБОТКЕ",

            coming:
                "СКОРО",

            releases:
                "РЕЛИЗЫ",

            huggingFaceReleases:
                "Hugging Face · Релизы",

            viewAIReleases:
                "Открыть релизы KNOWME AI",

            project1Text:
                "Современный многоязычный коммерческий сайт с адаптивным дизайном, анимациями, SEO и настройками безопасности.",


            project2Title:
                "KNOWME Studio — Production",

            project2Text:
                "Рабочий сайт knowme-studio.onrender.com с Flask backend, PostgreSQL, панелью администратора и многоязычными сценариями.",


            project3Title:
                "KNOWME AI",

            project3Text:
                "Релиз KNOWME AI для Windows и страница распространения установщика. Актуальные файлы и сведения о выпуске доступны на Hugging Face.",


            publishedAt:
                "Опубликованный сайт",

            view:
                "Открыть сайт",


            ctaTitle:
                "Есть идея для проекта?",

            ctaText:
                "Давайте превратим вашу идею в современный, быстрый и профессиональный сайт.",

            ctaButton:
                "Начать проект"
        }

    },


    /* =====================================================
       ARMENIAN
    ===================================================== */

    hy: {

        nav: {
            why: "Ինչու KNOWME?",
            home: "Գլխավոր",
            prices: "Գներ",
            projects: "Նախագծեր",
            contact: "Կապ",
            startProject: "Սկսել նախագիծը"
        },



        whyKnowme: {

            brand: "KNOWME",
            tagline: "ՍԱ ՊԱՐԶԱՊԵՍ ԿԱՅՔ ՉԷ։",
            label: "ԻՆՉՈՒ KNOWME?",
            title: "Ավելին, քան կայք։ Ամբողջական թվային համակարգ։",
            description: "Ես կայքերը կառուցում եմ որպես ամբողջական թվային պրոդուկտներ՝ ինտերֆեյսից և backend logic-ից մինչև տվյալներ, անվտանգություն և հրապարակում։",
            capabilitiesLabel: "ՀՆԱՐԱՎՈՐՈՒԹՅՈՒՆՆԵՐ",
            capabilitiesTitle: "Ի՞նչ կարող է կառուցել KNOWME-ը։",
            card1Title: "Անհատական կայքեր",
            card1Text: "Ժամանակակից responsive կայքեր, որոնք կառուցվում են բիզնեսի իրական նպատակների շուրջ։",
            card2Title: "Web Applications",
            card2Text: "Դինամիկ համակարգեր՝ route-երով, form-երով, authentication-ով և business logic-ով։",
            card3Title: "Backend համակարգեր",
            card3Text: "Python և Flask հավելվածներ՝ միացված իրական տվյալների բազաների և API-ների հետ։",
            card4Title: "Անվտանգ ճարտարապետություն",
            card4Text: "Authentication, access control, validation և անվտանգության կարգավորումներ։",
            card5Title: "Տվյալների բազաներ",
            card5Text: "Կառուցվածքային տվյալներ PostgreSQL-ով և application-level ինտեգրմամբ։",
            card6Title: "Production deployment",
            card6Text: "Իրական deployment գործընթացներ՝ production միջավայրի համար։",
            mindsetLabel: "ՄՏԱԾԵԼԱԿԵՐՊ",
            mindsetTitle: "Մտածել։ Նախագծել։ Կառուցել։ Պաշտպանել։ Հրապարակել։",
            mind1: "ՄՏԱԾԵԼ",
            mind2: "ՆԱԽԱԳԾԵԼ",
            mind3: "ԿԱՌՈՒՑԵԼ",
            mind4: "ՊԱՇՏՊԱՆԵԼ",
            mind5: "ՀՐԱՊԱՐԱԿԵԼ",
            finalLabel: "ՊԱՏՐԱ՞ՍՏ ԵՔ ՍԿՍԵԼՈՒ",
            finalTitle: "Ձեր գաղափարը կարող է դառնալ իրական պրոդուկտ։",
            finalText: "Եկեք ստեղծենք ինչ-որ յուրահատուկ, օգտակար և իրական օգտատերերի համար պատրաստ բան։",
            finalButton: "Բացել KNOWME-ը"
        },

        /* =================================================
           HOME
        ================================================= */

        home: {

            title:
                "Ժամանակակից կայքեր։ Հզոր լուծումներ։",

            description:
                "Արագ, անվտանգ և ժամանակակից կայքեր բիզնեսների և մասնագետների համար։",

            projects:
                "Տեսնել նախագծերը",

            contact:
                "Կապվել ինձ հետ"
        },



        /* =================================================
           HOME PROCESS
        ================================================= */

        homeProcess: {
            badge: "ԻՆՉՊԵՍ ԵՄ ՍՏԵՂԾՈՒՄ",
            title: "Գաղափարից մինչև իրական աշխատող արդյունք։",
            description: "Ուժեղ կայքը միայն գեղեցիկ էկրան չէ։ Այն ներառում է պլանավորում, հստակ ինտերֆեյս, վստահելի կոդ, մանրակրկիտ թեստավորում և իրական օգտատերերի համար պատրաստ հրապարակում։",
            strategy: "Ռազմավարություն",
            design: "UI / UX",
            development: "Մշակում",
            testing: "Թեստավորում",
            button: "Դիտել ծառայությունների տարբերակները",
            step1Title: "Հասկանալ նպատակը",
            step1Text: "Սկզբում հասկանում եմ բիզնեսի նպատակը, լսարանը և այն ֆունկցիոնալությունը, որն իրականում անհրաժեշտ է կայքին։",
            step2Title: "Նախագծել փորձառությունը",
            step2Text: "Կառուցվածքը ձևավորվում է հստակ նավիգացիայի, responsive դիզայնի և ճիշտ տեսողական հիերարխիայի շուրջ։",
            step3Title: "Կառուցել համակարգը",
            step3Text: "Frontend-ը և backend-ը միացվում են մեկ ամբողջական ու պահպանելի հավելվածի մեջ՝ առանձին կտորների փոխարեն։",
            step4Title: "Թեստավորել և հրապարակել",
            step4Text: "Հրապարակումից առաջ ստուգվում են mobile տարբերակը, form-երը, route-երը և անվտանգության հիմնական կարգավորումները։"
        },

        /* =================================================
           HOME TECHNOLOGY
        ================================================= */

        homeTech: {
            badge: "ԺԱՄԱՆԱԿԱԿԻՑ ՎԵԲ ՄՇԱԿՈՒՄ",
            title: "Frontend-ը, backend-ը և անվտանգությունը աշխատում են միասին։",
            description: "Պրոֆեսիոնալ վեբ նախագիծը համակարգ է։ Ինտերֆեյսը, server logic-ը, տվյալները և անվտանգությունը պետք է սկզբից աշխատեն որպես մեկ ամբողջություն։",
            frontendTitle: "Արագ և responsive ինտերֆեյս",
            frontendText: "HTML-ը, CSS-ը և JavaScript-ը ստեղծում են ինտերֆեյսներ, որոնք ճիշտ հարմարվում են համակարգչին, պլանշետին և հեռախոսին։",
            backendTitle: "Իրական server logic",
            backendText: "Flask-ը և Python-ը կարող են կառավարել form-երը, authentication-ը, API-ները, business logic-ը և dynamic էջերը։",
            databaseTitle: "Կառուցվածքային տվյալներ",
            databaseText: "Տվյալների բազաները պահում են ինֆորմացիան կազմակերպված, որոնելի և պատրաստ հետագա ընդլայնման համար։",
            securityTitle: "Անվտանգություն հենց նախագծում",
            securityText: "Validation-ը, անվտանգ authentication-ը, security headers-ը և access control-ը հաշվի են առնվում հավելվածի կառուցվածքը նախագծելիս։",
            appStatus: "● Flask հավելված",
            codeFeature1: "Մաքուր route-եր",
            codeFeature2: "Վերօգտագործվող template-ներ",
            codeFeature3: "Անվտանգ backend",
            projectsButton: "Դիտել իմ նախագծերը →"
        },

        /* =================================================
           HOME FINAL CTA
        ================================================= */

        homeFinal: {
            badge: "ԳԱՂԱՓԱՐ ՈՒՆԵ՞Ք",
            title: "Եկեք ստեղծենք մի բան, որը նույնքան լավ կաշխատի, որքան գեղեցիկ կերևա։",
            description: "Ասեք՝ ինչ է ձեզ անհրաժեշտ, և միասին կընտրենք ճիշտ կառուցվածքը, ֆունկցիոնալությունը և մշակման մոտեցումը։",
            prices: "Դիտել գները",
            contact: "Սկսել նախագիծ"
        },
                chat: {
            badge: "KNOWME ԱՐՀԵՍՏԱԿԱՆ ԲԱՆԱԿԱՆՈՒԹՅՈՒՆ",
            title: "Ծանոթացեք KNOWME AI-ի հետ։",
            description: "Հարցեր տվեք, ուսումնասիրեք գաղափարներ և պարզեք, թե ինչ կարող է ստեղծել KNOWME Studio-ն։",
            assistant: "AI օգնական",
            ready: "ՊԱՏՐԱՍՏ Է",
            welcome: "Բարև։ Ես KNOWME AI-ն եմ։ Ինչո՞վ կարող եմ օգնել ձեզ։",
            inputLabel: "Ձեր հաղորդագրությունը",
            placeholder: "Հարցրեք KNOWME AI-ին...",
            send: "Ուղարկել հաղորդագրությունը",
            hint: "AI-ն կարող է սխալվել։ Մի ուղարկեք գաղտնաբառեր կամ գաղտնի տվյալներ։",
            providerNotice: "Հաղորդագրությունները OpenRouter-ի միջոցով ուղարկվում են ընտրված մոդելի մատակարարին։ Մի ուղարկեք գաղտնի տվյալներ։",
            you: "ԴՈՒՔ",
            thinking: "KNOWME AI-ն մշակում է հարցումը...",
            error: "Չհաջողվեց ստանալ պատասխան։ Փորձեք կրկին։",
            securityError: "Chat-ի անվտանգության token-ը բացակայում է։ Թարմացրեք էջը և փորձեք կրկին։",
            turnstileRequired: "Ուղարկելուց առաջ անցեք անվտանգության ստուգումը։",
            contextTooLarge: "Այս հարցումը չափազանց մեծ է հասանելի AI համատեքստի համար։ Կրճատեք վերջին հաղորդագրությունը և փորձեք կրկին։",
            requestTooLarge: "Chat-ի հարցումը չափազանց մեծ է։ Կրճատեք հաղորդագրությունը կամ պատմությունը և փորձեք կրկին։",
            temporarilyBusy: "KNOWME AI-ն ժամանակավորապես անհասանելի է։ Խնդրում ենք փորձել ավելի ուշ։",
            providerRateLimited: "Ընտրված AI մոդելն այս պահին զբաղված է։ Փորձեք ավելի ուշ կամ ընտրեք մեկ այլ մոդել։",
            dailyLimit: "KNOWME AI-ի օրական օգտագործման սահմանաչափը սպառվել է։",
            retryAfter: " Փորձեք կրկին մոտ {minutes} րոպեից։",
            rateLimited: "Chat-ին չափազանց շատ հարցումներ են ուղարկվել։ Փորձեք կրկին ավելի ուշ։"
        },
        /* =================================================
           PRICES
        ================================================= */

        prices: {

            title:
                "Կայքերի գներ",

            description:
                "Ընտրեք ձեր նախագծին համապատասխան փաթեթը։ Յուրաքանչյուր կայք ստեղծվում է ժամանակակից, հարմարեցվող և անվտանգության նկատմամբ ուշադրությամբ։",

            disclaimer: "Գները կարող են փոփոխվել՝ կախված նախագծի պահանջներից, համաձայնեցված պայմաններից և կիրառվող զեղչերից։",


            /* STARTER */

            starterType:
                "ՍԿՍՆԱԿ",

            starterTitle:
                "Landing Page",

            starterPrice:
                "80,000 AMD",

            starterInfo:
                "Հարմար է անձնական բրենդի, ծառայության կամ փոքր բիզնեսի համար։",

            starterFeature1:
                "✓ Մեկ էջանոց կայք",

            starterFeature2:
                "✓ Ժամանակակից responsive դիզայն",

            starterFeature3:
                "✓ Հարմարեցում հեռախոսների համար",

            starterFeature4:
                "✓ Կապի բաժին",

            starterFeature5:
                "✓ Telegram / WhatsApp հղումներ",

            starterFeature6:
                "✓ Հիմնական SEO կարգավորում",

            starterFeature7:
                "✓ Հիմնական անվտանգության կարգավորում",

            starterTime:
                "Պատրաստման ժամկետ՝ 3–5 օր",


            /* BUSINESS */

            recommended:
                "ԱՌԱՋԱՐԿՎՈՒՄ Է",

            businessType:
                "ԲԻԶՆԵՍ",

            businessTitle:
                "Բիզնես կայք",

            businessPrice:
                "150,000 AMD",

            businessInfo:
                "Լիարժեք կայք բիզնեսի համար՝ պրոֆեսիոնալ առցանց ներկայությամբ։",

            businessFeature1:
                "✓ Մի քանի էջ",

            businessFeature2:
                "✓ Premium responsive դիզայն",

            businessFeature3:
                "✓ Հարմարեցում հեռախոսների համար",

            businessFeature4:
                "✓ Կապի ձև",

            businessFeature5:
                "✓ SEO օպտիմալացում",

            businessFeature6:
                "✓ Անվտանգության կարգավորում",

            businessFeature7:
                "✓ Սոցիալական ցանցերի ինտեգրում",

            businessFeature8:
                "✓ Հիմնական անիմացիաներ",

            businessTime:
                "Պատրաստման ժամկետ՝ 7–14 օր",


            /* CUSTOM */

            customType:
                "ԱՆՀԱՏԱԿԱՆ",

            customTitle:
                "Անհատական վեբ նախագիծ",

            customPrice:
                "Պայմանագրային",

            customInfo:
                "Նախագծերի համար, որոնց անհրաժեշտ է backend, տվյալների բազա կամ հատուկ ֆունկցիոնալություն։",

            customFeature1:
                "✓ Անհատական frontend",

            customFeature2:
                "✓ Flask backend",

            customFeature3:
                "✓ Տվյալների բազայի ինտեգրում",

            customFeature4:
                "✓ Authentication համակարգ",

            customFeature5:
                "✓ Admin panel",

            customFeature6:
                "✓ Անհատական API ֆունկցիոնալություն",

            customFeature7:
                "✓ Ընդլայնված անվտանգություն",

            customFeature8:
                "✓ Կայքի հրապարակման կարգավորում",

            customTime:
                "Պատրաստման ժամկետը կախված է նախագծից",


            order:
                "Պատվիրել կայք",

            discuss:
                "Քննարկել նախագիծը",


            noteTitle:
                "Այլ լուծո՞ւմ է անհրաժեշտ",

            noteText:
                "Յուրաքանչյուր նախագիծ տարբեր է։ Կապվեք ինձ հետ, և ես կառաջարկեմ ձեր պահանջներին և բյուջեին համապատասխան լուծում։",

            noteButton:
                "Կապվել KNOWME Studio-ի հետ"
        },


        /* =================================================
           PROJECTS
        ================================================= */

        projects: {

            title:
                "Իմ նախագծերը",

            description:
                "Դիտեք իմ վեբ նախագծերը, օգտագործված տեխնոլոգիաները և թվային լուծումները։",

            live:
                "ՀՐԱՊԱՐԱԿՎԱԾ",

            development:
                "ՄՇԱԿՄԱՆ ՓՈՒԼՈՒՄ",

            coming:
                "ՇՈՒՏՈՎ",

            releases:
                "ԹՈՂԱՐԿՈՒՄՆԵՐ",

            huggingFaceReleases:
                "Hugging Face · Թողարկումներ",

            viewAIReleases:
                "Դիտել KNOWME AI-ի թողարկումները",

            project1Text:
                "Ժամանակակից բազմալեզու կոմերցիոն կայք՝ responsive դիզայնով, անիմացիաներով, SEO-ով և անվտանգության կարգավորումներով։",


            project2Title:
                "KNOWME Studio — Production",

            project2Text:
                "Գործող knowme-studio.onrender.com կայքը՝ Flask backend-ով, PostgreSQL-ով, ադմինիստրատիվ վահանակով և բազմալեզու հնարավորություններով։",


            project3Title:
                "KNOWME AI",

            project3Text:
                "KNOWME AI-ի Windows տարբերակի թողարկումն ու տեղադրիչի բաշխման էջը։ Թարմ ֆայլերն ու թողարկման տվյալները հասանելի են Hugging Face-ում։",


            publishedAt:
                "Հրապարակված կայք",

            view:
                "Դիտել կայքը",


            ctaTitle:
                "Ունե՞ք նախագծի գաղափար",

            ctaText:
                "Եկեք ձեր գաղափարը վերածենք ժամանակակից, արագ և պրոֆեսիոնալ կայքի։",

            ctaButton:
                "Սկսել նախագիծ"
        }

    }

};


Object.assign(translations.en.chat, {
    dailyLimit: "You've reached today's guest AI allowance.",
    accountAllowance: "This KNOWME account has reached today's AI allowance.",
    platformCapacity: "KNOWME AI has reached today's platform capacity.",
    requestInProgress: "An AI request is already in progress in this browser. Wait for it to finish.",
    retryAfterSeconds: " Please try again in about {seconds} seconds."
});
Object.assign(translations.ru.chat, {
    dailyLimit: "Исчерпан дневной гостевой лимит KNOWME AI.",
    accountAllowance: "Дневной лимит ИИ для этой учётной записи KNOWME исчерпан.",
    platformCapacity: "KNOWME AI достиг дневной ёмкости платформы. Попробуйте позже.",
    requestInProgress: "В этом браузере уже выполняется запрос к ИИ. Дождитесь его завершения.",
    retryAfterSeconds: " Попробуйте снова примерно через {seconds} сек."
});
Object.assign(translations.hy.chat, {
    dailyLimit: "Այսօրվա KNOWME AI-ի հյուրերի օրական սահմանաչափը սպառվել է։",
    accountAllowance: "Այս KNOWME հաշվի այսօրվա AI սահմանաչափը սպառվել է։",
    platformCapacity: "KNOWME AI-ն այսօր հասել է հարթակի օգտագործման սահմանաչափին։ Փորձեք կրկին ավելի ուշ։",
    requestInProgress: "Այս դիտարկիչից AI հարցումն արդեն ընթացքի մեջ է։ Սպասեք ավարտին, ապա փորձեք կրկին։",
    retryAfterSeconds: " Փորձեք կրկին մոտ {seconds} վայրկյանից։"
});


/* =========================================================
   START PROJECT — MULTILINGUAL COPY
========================================================= */

Object.assign(translations.en, {
    startProject: {
        eyebrow: "PROJECT CONFIGURATOR",
        title: "Let's define your next website.",
        intro: "Choose the direction, visual style and functionality. Your brief will be sent to KNOWME Studio for review and confirmation.",
        live: "PROJECT BRIEF",
        asideTitle: "A clear brief creates a stronger result.",
        asideText: "Tell us what you want to build. We will review the scope, identify the right technical approach and contact you to confirm the next steps.",
        process1Title: "Your direction", process1Text: "Purpose and website type",
        process2Title: "Visual language", process2Text: "Style, layout and pages",
        process3Title: "Functionality", process3Text: "Features and project scope",
        process4Title: "Confirmation", process4Text: "Contact and project review",
        asideFoot: "THINK · DESIGN · ENGINEER · LAUNCH", formKicker: "BUILD YOUR BRIEF",
        step1Title: "What are we building?", step2Title: "How should it look?", step3Title: "What should it do?", step4Title: "Review and contact details",
        step1: "Type", step2: "Design", step3: "Features", step4: "Contact",
        typeLabel: "Choose the type of website", typeHint: "Select the option that best describes your idea.",
        typeBusiness: "Business website", typeBusinessText: "Company, service or organization",
        typePortfolio: "Portfolio", typePortfolioText: "Personal work and professional profile",
        typeStore: "Online store", typeStoreText: "Products, cart and online sales",
        typeLanding: "Landing page", typeLandingText: "One focused page and one main action",
        typeWebapp: "Web application", typeWebappText: "Custom logic, accounts or dashboards",
        typeOther: "Not sure yet", typeOtherText: "I want to discuss the idea first",
        goalLabel: "What is the main goal?", goalLeads: "Get more clients", goalSales: "Sell products", goalBooking: "Accept bookings", goalBrand: "Build a personal brand", goalInfo: "Present information", goalOther: "Other goal",
        designLabel: "Choose the visual direction", designHint: "This is a starting point. The final design will be refined during project planning.",
        styleModern: "Modern", styleModernText: "Bold layout and current UI patterns", styleMinimal: "Minimal", styleMinimalText: "Clean, calm and focused", styleCorporate: "Corporate", styleCorporateText: "Structured and professional", styleLuxury: "Luxury", styleLuxuryText: "Elegant details and contrast", styleCreative: "Creative", styleCreativeText: "Expressive and experimental", styleFuture: "Futuristic", styleFutureText: "Technology-led visual language", styleReference: "Based on a reference", styleReferenceText: "I will share an example website",
        pagesLabel: "How large should the website be?", pagesOne: "1 page", pagesSmall: "3–5 pages", pagesMedium: "6–10 pages", pagesLarge: "10+ pages", pagesUnsure: "Not sure",
        primaryColor: "Primary color", secondaryColor: "Secondary color", referenceLabel: "Reference website (optional)", referencePlaceholder: "https://example.com", referenceHint: "Share a link only if you have a visual example in mind.",
        featuresLabel: "Choose pages and functionality", featuresHint: "Select everything you think you may need. We can refine the scope together.", requiredPagesLabel: "Pages or sections", pageHome: "Home", pageAbout: "About", pageServices: "Services", pageProjects: "Projects / Portfolio", pagePricing: "Pricing", pageBlog: "Blog / News", pageContact: "Contact", pageFaq: "FAQ", pageShop: "Shop / Products", pageOther: "Other",
        functionalityLabel: "Additional functionality", featureContact: "Contact form", featureAccounts: "User accounts / login", featureAdmin: "Admin dashboard", featurePayments: "Online payments", featureBooking: "Booking system", featureMulti: "Multiple languages", featureBlog: "Blog / CMS", featureSearch: "Website search", featureNewsletter: "Newsletter", featureApi: "API integration", featureSeo: "SEO setup", featureAnimations: "Animations / interactions", featureChat: "Live chat / AI assistant",
        budgetLabel: "Estimated budget", budget1: "Under 100,000 AMD", budget2: "100,000–250,000 AMD", budget3: "250,000–500,000 AMD", budget4: "500,000+ AMD", budgetDiscuss: "Let's discuss",
        deadlineLabel: "When would you like to launch?", deadlineAsap: "As soon as possible", deadlineTwoWeeks: "Within 2 weeks", deadlineMonth: "Within a month", deadlineFlexible: "Flexible",
        contactLabel: "A few final details", contactHint: "Tell us how to reach you and add any details that will help us understand the project.", audienceLabel: "Who is the website for? (optional)", audiencePlaceholder: "e.g. local customers, companies, students...", descriptionLabel: "Describe your idea *", descriptionPlaceholder: "Tell us what the website should do, what problem it solves and anything else we should know...", descriptionHint: "20–3,000 characters. Do not include passwords or confidential information.", yourContact: "Your contact details", nameLabel: "Full name *", emailLabel: "Email address *", phoneLabel: "Phone / Telegram (optional)", companyLabel: "Company (optional)",
        summaryLabel: "YOUR PROJECT SUMMARY", summaryEmpty: "Your selections will appear here as you complete the form.", consent: "I agree that KNOWME Studio may use these details to review my project request and contact me about it.", privateNote: "Your brief is sent securely over HTTPS.", previous: "Back", continue: "Continue", submit: "Send project brief", footer: "A thoughtful process. A secure result.", needHelp: "Need help? Contact us",
        validationRequired: "Complete the required selections before continuing.", validationPages: "Choose at least one page or section.", validationContact: "Complete your name, email, project description and consent.", validationEmail: "Enter a valid email address.", validationReference: "Use a valid http or https reference link.",
        modelsKicker: "OPTIONAL · FREE 3D ASSETS",
        modelsTitle: "Add a 3D element to your website",
        modelsIntro: "Choose from the free 3D models offered by KNOWME Studio. Your selection will be included in the project brief.",
        modelsSelected: "selected",
        modelsFree: "FREE",
        modelsEmptyTitle: "The free 3D collection is being prepared.",
        modelsEmptyText: "Free models will appear here as selectable options once the collection is added.",
        modelsEmptyNote: "You can continue your project request without selecting a 3D model.",
        modelsLicense: "Each published model will include its license and usage conditions.",
        heroIndex: '01 / DIGITAL EXPERIENCE',
        heroKicker: 'PROJECT BUILDER',
        heroManifestoLabel: '/// MANIFESTO',
        heroManifesto: 'Your idea is the starting point. Shape the experience, define the system, and see your direction take form.',
        heroTitle: 'Enter the universe of your next website.',
        heroIntro: 'Explore the Milky Way. Place your idea at the center. Build your website.',
        heroLabelOne: 'MILKY WAY GALAXY',
        heroLabelTwo: 'BLACK HOLE',
        heroLabelThree: 'ACCRETION DISK',
        heroScrollHint: 'SCROLL TO DISCOVER',
        heroSound: 'SOUND: OFF',
        heroScrollText: 'SCROLL TO BUILD YOUR WEBSITE',
        heroLoading: 'LOADING MILKY WAY + BLACK HOLE MODELS',
        heroReady: 'MILKY WAY + BLACK HOLE · 3D READY',
        heroPartial: 'PARTIAL 3D MODEL LOAD · CHECK ASSETS',
        heroFallback: '3D PREVIEW NOT AVAILABLE · STATIC FALLBACK',
        previewDesktop: 'DESKTOP',
        previewMobile: 'MOBILE',
        securityBaselineShort: 'BASELINE',
        securityExtra: 'EXTRA',
        topSummary: 'YOUR PROJECT / LIVE CONFIGURATION',
        summaryType: 'TYPE',
        summaryStyle: 'STYLE',
        summarySecurity: 'SECURITY',
        domainLabel: 'Preferred domain (optional)',
        domainPlaceholder: 'yourbrand.com',
        domainHint: 'Enter the domain name only. Leave empty if you need help choosing one.',
        layoutLabel: 'Page composition',
        layoutHint: 'Choose the structure that best fits the content.',
        layoutBalanced: 'Balanced',
        layoutEditorial: 'Editorial',
        layoutGrid: 'Grid-based',
        layoutImmersive: 'Immersive',
        fontLabel: 'Typography direction',
        fontModern: 'Modern sans',
        fontGeometric: 'Geometric',
        fontEditorial: 'Editorial',
        fontTechnical: 'Technical',
        motionLabel: 'Motion intensity',
        motionSubtle: 'Subtle',
        motionExpressive: 'Expressive',
        motionNone: 'No motion',
        securityKicker: 'SECURITY REQUIREMENTS',
        securityLabel: 'Additional protection requirements',
        securityHint: 'Core security practices remain part of every suitable build. Select any extra controls your project may need.',
        securityMfa: 'Multi-factor authentication',
        securityRoles: 'Role-based access control',
        securityAudit: 'Admin activity logs',
        securityBackups: 'Automated backups',
        securityPrivacy: 'Data privacy controls',
        securityPayments: 'Payment-flow protection',
        securityBaseline: 'Secure configuration, validation and HTTPS are considered as part of the technical scope.',
        previewKicker: 'LIVE CANVAS',
        previewTitle: 'Your website takes shape',
        previewLive: 'LIVE',
        previewHeadline: 'A clearer way to stand out.',
        previewDescription: 'A considered digital experience, shaped around your business.',
        previewButton: 'Discover more ↗',
        previewNote: 'Illustrative preview · final design is refined during planning'
    }
});

Object.assign(translations.ru, {
    startProject: {
        eyebrow: "КОНФИГУРАТОР ПРОЕКТА",
        title: "Давайте определим ваш будущий сайт.",
        intro: "Выберите направление, визуальный стиль и функции. Заявка будет отправлена в KNOWME Studio для рассмотрения и подтверждения.",
        live: "БРИФ ПРОЕКТА", asideTitle: "Чёткое задание — основа сильного результата.",
        asideText: "Расскажите, что вы хотите создать. Мы оценим объём, подберём технический подход и свяжемся с вами для подтверждения следующих шагов.",
        process1Title: "Ваше направление", process1Text: "Цель и тип сайта", process2Title: "Визуальный стиль", process2Text: "Стиль, структура и страницы", process3Title: "Функциональность", process3Text: "Возможности и объём проекта", process4Title: "Подтверждение", process4Text: "Контакт и проверка проекта",
        asideFoot: "ИДЕЯ · ДИЗАЙН · РАЗРАБОТКА · ЗАПУСК", formKicker: "СОЗДАЙТЕ БРИФ",
        step1Title: "Что мы создаём?", step2Title: "Как это должно выглядеть?", step3Title: "Что сайт должен уметь?", step4Title: "Проверка и контакты",
        step1: "Тип", step2: "Дизайн", step3: "Функции", step4: "Контакты",
        typeLabel: "Выберите тип сайта", typeHint: "Выберите вариант, который лучше всего описывает вашу идею.",
        typeBusiness: "Бизнес-сайт", typeBusinessText: "Компания, услуги или организация", typePortfolio: "Портфолио", typePortfolioText: "Работы и профессиональный профиль", typeStore: "Интернет-магазин", typeStoreText: "Товары, корзина и онлайн-продажи", typeLanding: "Лендинг", typeLandingText: "Одна целевая страница и одно главное действие", typeWebapp: "Веб-приложение", typeWebappText: "Собственная логика, аккаунты или панели управления", typeOther: "Пока не знаю", typeOtherText: "Сначала хочу обсудить идею",
        goalLabel: "Какова главная цель?", goalLeads: "Привлекать клиентов", goalSales: "Продавать товары", goalBooking: "Принимать бронирования", goalBrand: "Развивать личный бренд", goalInfo: "Представлять информацию", goalOther: "Другая цель",
        designLabel: "Выберите визуальное направление", designHint: "Это отправная точка. Финальный дизайн уточняется во время планирования проекта.",
        styleModern: "Современный", styleModernText: "Выразительная структура и актуальный интерфейс", styleMinimal: "Минимализм", styleMinimalText: "Чистый, спокойный и лаконичный стиль", styleCorporate: "Корпоративный", styleCorporateText: "Структурированный и профессиональный", styleLuxury: "Премиальный", styleLuxuryText: "Элегантные детали и контраст", styleCreative: "Креативный", styleCreativeText: "Выразительный и экспериментальный", styleFuture: "Футуристичный", styleFutureText: "Технологичная визуальная подача", styleReference: "По примеру", styleReferenceText: "Я отправлю пример сайта",
        pagesLabel: "Какого размера должен быть сайт?", pagesOne: "1 страница", pagesSmall: "3–5 страниц", pagesMedium: "6–10 страниц", pagesLarge: "Более 10 страниц", pagesUnsure: "Не уверен",
        primaryColor: "Основной цвет", secondaryColor: "Дополнительный цвет", referenceLabel: "Пример сайта (необязательно)", referencePlaceholder: "https://example.com", referenceHint: "Добавьте ссылку, если у вас есть визуальный пример.",
        featuresLabel: "Выберите страницы и функции", featuresHint: "Отметьте всё, что может понадобиться. Объём можно уточнить вместе.", requiredPagesLabel: "Страницы или разделы", pageHome: "Главная", pageAbout: "О нас", pageServices: "Услуги", pageProjects: "Проекты / Портфолио", pagePricing: "Цены", pageBlog: "Блог / Новости", pageContact: "Контакты", pageFaq: "Вопросы и ответы", pageShop: "Магазин / Товары", pageOther: "Другое",
        functionalityLabel: "Дополнительные функции", featureContact: "Форма обратной связи", featureAccounts: "Аккаунты / вход пользователей", featureAdmin: "Панель администратора", featurePayments: "Онлайн-платежи", featureBooking: "Система бронирования", featureMulti: "Несколько языков", featureBlog: "Блог / CMS", featureSearch: "Поиск по сайту", featureNewsletter: "Рассылка", featureApi: "Интеграция API", featureSeo: "Настройка SEO", featureAnimations: "Анимации / интерактивность", featureChat: "Онлайн-чат / ИИ-помощник",
        budgetLabel: "Предполагаемый бюджет", budget1: "До 100 000 AMD", budget2: "100 000–250 000 AMD", budget3: "250 000–500 000 AMD", budget4: "От 500 000 AMD", budgetDiscuss: "Обсудим",
        deadlineLabel: "Когда хотите запустить сайт?", deadlineAsap: "Как можно скорее", deadlineTwoWeeks: "В течение 2 недель", deadlineMonth: "В течение месяца", deadlineFlexible: "Срок гибкий",
        contactLabel: "Осталось несколько деталей", contactHint: "Укажите, как с вами связаться, и добавьте сведения, которые помогут понять проект.", audienceLabel: "Для кого предназначен сайт? (необязательно)", audiencePlaceholder: "Например: местные клиенты, компании, студенты...", descriptionLabel: "Опишите вашу идею *", descriptionPlaceholder: "Расскажите, что должен делать сайт, какую задачу решать и что ещё важно знать...", descriptionHint: "От 20 до 3 000 символов. Не указывайте пароли и конфиденциальные данные.", yourContact: "Ваши контактные данные", nameLabel: "Имя и фамилия *", emailLabel: "Электронная почта *", phoneLabel: "Телефон / Telegram (необязательно)", companyLabel: "Компания (необязательно)",
        summaryLabel: "КРАТКО О ПРОЕКТЕ", summaryEmpty: "Ваш выбор появится здесь по мере заполнения формы.", consent: "Я разрешаю KNOWME Studio использовать эти данные для рассмотрения заявки и связи со мной.", privateNote: "Бриф отправляется по защищённому HTTPS-соединению.", previous: "Назад", continue: "Продолжить", submit: "Отправить бриф", footer: "Продуманный процесс. Надёжный результат.", needHelp: "Нужна помощь? Свяжитесь с нами",
        validationRequired: "Заполните обязательные поля перед продолжением.", validationPages: "Выберите хотя бы одну страницу или раздел.", validationContact: "Укажите имя, электронную почту, описание проекта и согласие.", validationEmail: "Введите корректный адрес электронной почты.", validationReference: "Укажите корректную ссылку с http или https.",
        modelsKicker: "ДОПОЛНИТЕЛЬНО · БЕСПЛАТНЫЕ 3D-МОДЕЛИ",
        modelsTitle: "Добавьте 3D-элемент на свой сайт",
        modelsIntro: "Выберите бесплатные 3D-модели, предлагаемые KNOWME Studio. Ваш выбор будет включён в описание проекта.",
        modelsSelected: "выбрано",
        modelsFree: "БЕСПЛАТНО",
        modelsEmptyTitle: "Коллекция бесплатных 3D-моделей готовится.",
        modelsEmptyText: "После добавления коллекции бесплатные модели появятся здесь как варианты для выбора.",
        modelsEmptyNote: "Вы можете отправить заявку, не выбирая 3D-модель.",
        modelsLicense: "Для каждой опубликованной модели будут указаны лицензия и условия использования.",
        heroIndex: '01 / ЦИФРОВОЙ ОПЫТ',
        heroKicker: 'КОНСТРУКТОР ПРОЕКТА',
        heroManifestoLabel: '/// МАНИФЕСТ',
        heroManifesto: 'Ваша идея — отправная точка. Сформируйте впечатление, определите систему и увидьте, как обретает форму ваш замысел.',
        heroTitle: 'Откройте вселенную своего будущего сайта.',
        heroIntro: 'Исследуйте Млечный Путь. Поместите идею в центр. Создайте свой сайт.',
        heroLabelOne: 'ГАЛАКТИКА МЛЕЧНЫЙ ПУТЬ',
        heroLabelTwo: 'ЧЁРНАЯ ДЫРА',
        heroLabelThree: 'АККРЕЦИОННЫЙ ДИСК',
        heroScrollHint: 'ПРОКРУТИТЕ ВНИЗ',
        heroSound: 'ЗВУК: ВЫКЛ.',
        heroScrollText: 'ПРОКРУТИТЕ, ЧТОБЫ СОЗДАТЬ САЙТ',
        heroLoading: 'ЗАГРУЗКА МОДЕЛЕЙ МЛЕЧНОГО ПУТИ И ЧЁРНОЙ ДЫРЫ',
        heroReady: 'МЛЕЧНЫЙ ПУТЬ + ЧЁРНАЯ ДЫРА · 3D ГОТОВО',
        heroPartial: 'ЗАГРУЖЕНА ЧАСТЬ 3D-МОДЕЛЕЙ · ПРОВЕРЬТЕ ФАЙЛЫ',
        heroFallback: '3D-ПРЕДПРОСМОТР НЕДОСТУПЕН · СТАТИЧЕСКИЙ РЕЖИМ',
        previewDesktop: 'КОМПЬЮТЕР',
        previewMobile: 'ТЕЛЕФОН',
        securityBaselineShort: 'БАЗОВАЯ',
        securityExtra: 'ДОП.',
        topSummary: 'ВАШ ПРОЕКТ / ТЕКУЩАЯ КОНФИГУРАЦИЯ',
        summaryType: 'ТИП',
        summaryStyle: 'СТИЛЬ',
        summarySecurity: 'ЗАЩИТА',
        domainLabel: 'Предпочитаемый домен (необязательно)',
        domainPlaceholder: 'yourbrand.com',
        domainHint: 'Укажите только доменное имя. Оставьте поле пустым, если нужна помощь с выбором.',
        layoutLabel: 'Композиция страницы',
        layoutHint: 'Выберите структуру, которая лучше подходит содержанию.',
        layoutBalanced: 'Сбалансированная',
        layoutEditorial: 'Редакционная',
        layoutGrid: 'Сетка',
        layoutImmersive: 'Иммерсивная',
        fontLabel: 'Типографика',
        fontModern: 'Современный гротеск',
        fontGeometric: 'Геометрическая',
        fontEditorial: 'Редакционная',
        fontTechnical: 'Техническая',
        motionLabel: 'Интенсивность анимации',
        motionSubtle: 'Сдержанная',
        motionExpressive: 'Выразительная',
        motionNone: 'Без анимации',
        securityKicker: 'ТРЕБОВАНИЯ К БЕЗОПАСНОСТИ',
        securityLabel: 'Дополнительные требования к защите',
        securityHint: 'Базовые меры безопасности входят в подходящий объём работ. Отметьте дополнительные механизмы, которые могут понадобиться проекту.',
        securityMfa: 'Многофакторная аутентификация',
        securityRoles: 'Ролевое управление доступом',
        securityAudit: 'Журнал действий администратора',
        securityBackups: 'Автоматические резервные копии',
        securityPrivacy: 'Контроль конфиденциальности данных',
        securityPayments: 'Защита платёжных операций',
        securityBaseline: 'Безопасная конфигурация, проверка данных и HTTPS учитываются в техническом объёме проекта.',
        previewKicker: 'ЖИВОЙ МАКЕТ',
        previewTitle: 'Ваш сайт обретает форму',
        previewLive: 'В РЕАЛЬНОМ ВРЕМЕНИ',
        previewHeadline: 'Выделитесь с ясной идеей.',
        previewDescription: 'Продуманный цифровой опыт, созданный вокруг задач вашего бизнеса.',
        previewButton: 'Подробнее ↗',
        previewNote: 'Концептуальный макет · финальный дизайн уточняется при планировании'
    }
});

Object.assign(translations.hy, {
    startProject: {
        eyebrow: "ՆԱԽԱԳԾԻ ԿՈՆՖԻԳՈՒՐԱՏՈՐ",
        title: "Եկեք որոշենք՝ ինչ կայք եք ցանկանում։",
        intro: "Ընտրեք կայքի ուղղությունը, արտաքին տեսքը և ֆունկցիոնալությունը։ Հայտը կուղարկվի KNOWME Studio՝ ուսումնասիրության և հաստատման համար։",
        live: "ՆԱԽԱԳԾԻ ՀԱՅՏ", asideTitle: "Հստակ առաջադրանքը լավ արդյունքի հիմքն է։",
        asideText: "Ներկայացրեք ձեր գաղափարը։ Մենք կուսումնասիրենք ծավալը, կընտրենք համապատասխան տեխնիկական մոտեցումը և կապ կհաստատենք հաջորդ քայլերը համաձայնեցնելու համար։",
        process1Title: "Ձեր ուղղությունը", process1Text: "Նպատակն ու կայքի տեսակը", process2Title: "Տեսողական ոճը", process2Text: "Ոճը, կառուցվածքն ու էջերը", process3Title: "Հնարավորությունները", process3Text: "Ֆունկցիաներն ու ծավալը", process4Title: "Հաստատում", process4Text: "Կապ և նախագծի ուսումնասիրություն",
        asideFoot: "ՄՏԱԾԵԼ · ՆԱԽԱԳԾԵԼ · ԿԱՌՈՒՑԵԼ · ԳՈՐԾԱՐԿԵԼ", formKicker: "ԿԱԶՄԵՔ ՁԵՐ ՀԱՅՏԸ",
        step1Title: "Ի՞նչ ենք կառուցելու։", step2Title: "Ինչպիսի՞ տեսք պետք է ունենա։", step3Title: "Ի՞նչ պետք է կարողանա անել։", step4Title: "Վերջնական տվյալներ և կապ",
        step1: "Տեսակ", step2: "Դիզայն", step3: "Ֆունկցիաներ", step4: "Կապ",
        typeLabel: "Ընտրեք կայքի տեսակը", typeHint: "Ընտրեք ձեր գաղափարը լավագույնս նկարագրող տարբերակը։",
        typeBusiness: "Բիզնես կայք", typeBusinessText: "Ընկերություն, ծառայություն կամ կազմակերպություն", typePortfolio: "Պորտֆոլիո", typePortfolioText: "Աշխատանքներ և մասնագիտական ներկայացում", typeStore: "Օնլայն խանութ", typeStoreText: "Ապրանքներ, զամբյուղ և առցանց վաճառք", typeLanding: "Landing page", typeLandingText: "Մեկ նպատակային էջ և հիմնական գործողություն", typeWebapp: "Վեբ հավելված", typeWebappText: "Անհատական տրամաբանություն, հաշիվներ կամ վահանակներ", typeOther: "Դեռ հստակ չէ", typeOtherText: "Նախ ցանկանում եմ քննարկել գաղափարը",
        goalLabel: "Ո՞րն է հիմնական նպատակը։", goalLeads: "Գրավել նոր հաճախորդներ", goalSales: "Վաճառել ապրանքներ", goalBooking: "Ընդունել ամրագրումներ", goalBrand: "Զարգացնել անձնական բրենդը", goalInfo: "Ներկայացնել տեղեկություն", goalOther: "Այլ նպատակ",
        designLabel: "Ընտրեք արտաքին տեսքի ուղղությունը", designHint: "Սա մեկնարկային ընտրություն է։ Վերջնական դիզայնը կհստակեցնենք նախագծման ընթացքում։",
        styleModern: "Ժամանակակից", styleModernText: "Արտահայտիչ կառուցվածք և արդի ինտերֆեյս", styleMinimal: "Մինիմալիստական", styleMinimalText: "Մաքուր, հանգիստ և կենտրոնացված", styleCorporate: "Կորպորատիվ", styleCorporateText: "Կազմակերպված և պրոֆեսիոնալ", styleLuxury: "Պրեմիում", styleLuxuryText: "Նրբագեղ դետալներ և հակադրություն", styleCreative: "Ստեղծագործական", styleCreativeText: "Արտահայտիչ և փորձարարական", styleFuture: "Ֆուտուրիստական", styleFutureText: "Տեխնոլոգիական տեսողական լեզու", styleReference: "Օրինակի հիման վրա", styleReferenceText: "Կուղարկեմ օրինակային կայքի հղում",
        pagesLabel: "Ի՞նչ ծավալի կայք է անհրաժեշտ։", pagesOne: "1 էջ", pagesSmall: "3–5 էջ", pagesMedium: "6–10 էջ", pagesLarge: "10-ից ավելի էջ", pagesUnsure: "Դեռ չգիտեմ",
        primaryColor: "Հիմնական գույն", secondaryColor: "Լրացուցիչ գույն", referenceLabel: "Օրինակային կայք (ըստ ցանկության)", referencePlaceholder: "https://example.com", referenceHint: "Տեղադրեք հղում, եթե ունեք տեսողական օրինակ։",
        featuresLabel: "Ընտրեք էջերն ու ֆունկցիաները", featuresHint: "Նշեք ձեզ անհրաժեշտ հնարավորությունները։ Ծավալը կարող ենք միասին հստակեցնել։", requiredPagesLabel: "Էջեր կամ բաժիններ", pageHome: "Գլխավոր", pageAbout: "Մեր մասին", pageServices: "Ծառայություններ", pageProjects: "Նախագծեր / Պորտֆոլիո", pagePricing: "Գներ", pageBlog: "Բլոգ / Նորություններ", pageContact: "Կապ", pageFaq: "Հաճախ տրվող հարցեր", pageShop: "Խանութ / Ապրանքներ", pageOther: "Այլ",
        functionalityLabel: "Լրացուցիչ հնարավորություններ", featureContact: "Կապի ձև", featureAccounts: "Օգտահաշիվներ / Մուտք", featureAdmin: "Ադմինիստրատորի վահանակ", featurePayments: "Առցանց վճարումներ", featureBooking: "Ամրագրման համակարգ", featureMulti: "Մի քանի լեզու", featureBlog: "Բլոգ / CMS", featureSearch: "Կայքի որոնում", featureNewsletter: "Նամակների բաժանորդագրություն", featureApi: "API ինտեգրում", featureSeo: "SEO կարգավորում", featureAnimations: "Անիմացիաներ / ինտերակտիվություն", featureChat: "Առցանց զրույց / AI օգնական",
        budgetLabel: "Նախատեսվող բյուջե", budget1: "Մինչև 100,000 AMD", budget2: "100,000–250,000 AMD", budget3: "250,000–500,000 AMD", budget4: "500,000+ AMD", budgetDiscuss: "Քննարկենք",
        deadlineLabel: "Ե՞րբ կցանկանաք գործարկել կայքը։", deadlineAsap: "Հնարավորինս շուտ", deadlineTwoWeeks: "2 շաբաթվա ընթացքում", deadlineMonth: "Մեկ ամսվա ընթացքում", deadlineFlexible: "Ժամկետը ճկուն է",
        contactLabel: "Եվս մի քանի մանրուք", contactHint: "Նշեք՝ ինչպես կապ հաստատել ձեզ հետ, և ավելացրեք նախագծին վերաբերող կարևոր տեղեկությունները։", audienceLabel: "Ո՞ւմ համար է նախատեսված կայքը։ (ըստ ցանկության)", audiencePlaceholder: "Օրինակ՝ տեղական հաճախորդներ, ընկերություններ, ուսանողներ...", descriptionLabel: "Նկարագրեք ձեր գաղափարը *", descriptionPlaceholder: "Նշեք՝ ինչ պետք է անի կայքը, ինչ խնդիր լուծի և ինչ այլ բան պետք է իմանանք...", descriptionHint: "20–3,000 նիշ։ Մի նշեք գաղտնաբառեր կամ գաղտնի տվյալներ։", yourContact: "Ձեր կապի տվյալները", nameLabel: "Անուն, ազգանուն *", emailLabel: "Էլեկտրոնային փոստ *", phoneLabel: "Հեռախոս / Telegram (ըստ ցանկության)", companyLabel: "Ընկերություն (ըստ ցանկության)",
        summaryLabel: "ՆԱԽԱԳԾԻ ԱՄՓՈՓՈՒՄ", summaryEmpty: "Ձեր ընտրությունները կհայտնվեն այստեղ՝ ձևը լրացնելուն զուգահեռ։", consent: "Համաձայն եմ, որ KNOWME Studio-ն օգտագործի այս տվյալները հայտը դիտարկելու և ինձ հետ կապ հաստատելու համար։", privateNote: "Հայտը փոխանցվում է HTTPS պաշտպանված կապով։", previous: "Հետ", continue: "Շարունակել", submit: "Ուղարկել նախագիծը", footer: "Մտածված գործընթաց։ Ապահով արդյունք։", needHelp: "Օգնությո՞ւն է պետք։ Կապ հաստատեք",
        validationRequired: "Շարունակելուց առաջ լրացրեք պարտադիր ընտրությունները։", validationPages: "Ընտրեք առնվազն մեկ էջ կամ բաժին։", validationContact: "Լրացրեք անունը, էլ. փոստը, նախագծի նկարագրությունը և համաձայնությունը։", validationEmail: "Մուտքագրեք վավեր էլեկտրոնային փոստի հասցե։",
        modelsKicker: "ԼՐԱՑՈՒՑԻՉ · ԱՆՎՃԱՐ 3D ՄՈԴԵԼՆԵՐ",
        modelsTitle: "Ավելացրու 3D տարր քո կայքին",
        modelsIntro: "Ընտրիր KNOWME Studio-ի առաջարկած անվճար 3D մոդելներից։ Ընտրությունդ կներառվի նախագծի հայտում։",
        modelsSelected: "ընտրված է",
        modelsFree: "ԱՆՎՃԱՐ",
        modelsEmptyTitle: "Անվճար 3D մոդելների հավաքածուն պատրաստվում է։",
        modelsEmptyText: "Հավաքածուն ավելացնելուց հետո անվճար մոդելները կհայտնվեն այստեղ՝ ընտրության համար։",
        modelsEmptyNote: "Կարող ես շարունակել հայտը՝ առանց 3D մոդել ընտրելու։",
        modelsLicense: "Յուրաքանչյուր հրապարակված մոդելի համար կնշվեն լիցենզիան և օգտագործման պայմանները։",
        heroIndex: '01 / ԹՎԱՅԻՆ ՓՈՐՁԱՌՈՒԹՅՈՒՆ',
        heroKicker: 'ՆԱԽԱԳԾԻ ԿԱՌՈՒՑԻՉ',
        heroManifestoLabel: '/// ՄԱՆԻՖԵՍՏ',
        heroManifesto: 'Քո գաղափարը մեկնարկային կետն է։ Ձևավորիր փորձառությունը, որոշիր համակարգը և տես՝ ինչպես է գաղափարդ ստանում տեսք։',
        heroTitle: 'Մուտք գործիր քո ապագա կայքի տիեզերք։',
        heroIntro: 'Ուսումնասիրիր Ծիր Կաթինը։ Տեղադրիր գաղափարդ կենտրոնում։ Կառուցիր կայքդ։',
        heroLabelOne: 'ԾԻՐ ԿԱԹԻՆ ԳԱԼԱԿՏԻԿԱ',
        heroLabelTwo: 'ՍԵՎ ԽՈՌՈՉ',
        heroLabelThree: 'ԱԿԿՐԵՑԻՈՆ ՍԿԱՎԱՌԱԿ',
        heroScrollHint: 'ԻՋԻՐ ՆԵՐՔԵՎ',
        heroSound: 'ՁԱՅՆ՝ ԱՆՋԱՏՎԱԾ',
        heroScrollText: 'ԻՋԻՐ՝ ԿԱՅՔԴ ԿԱՌՈՒՑԵԼՈՒ ՀԱՄԱՐ',
        heroLoading: 'ԾԻՐ ԿԱԹԻՆ ԳԱԼԱԿՏԻԿԱՅԻ ԵՎ ՍԵՎ ԽՈՌՈՉԻ ԲԵՌՆՈՒՄ',
        heroReady: 'ԾԻՐ ԿԱԹԻՆ + ՍԵՎ ԽՈՌՈՉ · 3D ՊԱՏՐԱՍՏ Է',
        heroPartial: '3D ՄՈԴԵԼՆԵՐԸ ՄԱՍՆԱԿԻ ԵՆ ԲԵՌՆՎԵԼ · ՍՏՈՒԳԻՐ ՖԱՅԼԵՐԸ',
        heroFallback: '3D ՆԱԽԱԴԻՏՈՒՄԸ ՀԱՍԱՆԵԼԻ ՉԷ · ՍՏԱՏԻԿ ՏԱՐԲԵՐԱԿ',
        previewDesktop: 'ՀԱՄԱԿԱՐԳԻՉ',
        previewMobile: 'ՀԵՌԱԽՈՍ',
        securityBaselineShort: 'ՀԻՄՆԱԿԱՆ',
        securityExtra: 'ԼՐԱՑՈՒՑԻՉ',
        topSummary: 'ՔՈ ՆԱԽԱԳԻԾԸ / ԸՆԹԱՑԻԿ ԿԱՐԳԱՎՈՐՈՒՄՆԵՐ',
        summaryType: 'ՏԵՍԱԿ',
        summaryStyle: 'ՈՃ',
        summarySecurity: 'ՊԱՇՏՊԱՆՈՒԹՅՈՒՆ',
        domainLabel: 'Նախընտրած դոմեյն (ըստ ցանկության)',
        domainPlaceholder: 'yourbrand.am',
        domainHint: 'Մուտքագրիր միայն դոմեյնի անունը։ Եթե ընտրության հարցում օգնություն է պետք, թող դատարկ։',
        layoutLabel: 'Էջի կառուցվածք',
        layoutHint: 'Ընտրիր բովանդակությանը համապատասխան կառուցվածքը։',
        layoutBalanced: 'Հավասարակշռված',
        layoutEditorial: 'Խմբագրական',
        layoutGrid: 'Ցանցային',
        layoutImmersive: 'Ընկղմող',
        fontLabel: 'Տառատեսակի ուղղություն',
        fontModern: 'Ժամանակակից sans',
        fontGeometric: 'Երկրաչափական',
        fontEditorial: 'Խմբագրական',
        fontTechnical: 'Տեխնիկական',
        motionLabel: 'Անիմացիայի ինտենսիվություն',
        motionSubtle: 'Նուրբ',
        motionExpressive: 'Արտահայտիչ',
        motionNone: 'Առանց շարժման',
        securityKicker: 'ԱՆՎՏԱՆԳՈՒԹՅԱՆ ՊԱՀԱՆՋՆԵՐ',
        securityLabel: 'Պաշտպանության լրացուցիչ պահանջներ',
        securityHint: 'Հիմնական անվտանգության միջոցները ներառվում են համապատասխան նախագծերում։ Նշիր լրացուցիչ մեխանիզմները, որոնք կարող են անհրաժեշտ լինել։',
        securityMfa: 'Բազմագործոն նույնականացում',
        securityRoles: 'Դերային հասանելիության կառավարում',
        securityAudit: 'Ադմինի գործողությունների մատյան',
        securityBackups: 'Ավտոմատ պահուստավորում',
        securityPrivacy: 'Տվյալների գաղտնիության վերահսկում',
        securityPayments: 'Վճարումների պաշտպանության մեխանիզմներ',
        securityBaseline: 'Անվտանգ կարգավորումները, տվյալների ստուգումը և HTTPS-ը հաշվի են առնվում տեխնիկական ծավալը որոշելիս։',
        previewKicker: 'ԿԵՆԴԱՆԻ ՆԱԽԱԴԻՏՈՒՄ',
        previewTitle: 'Քո կայքը ստանում է տեսք',
        previewLive: 'ԿԵՆԴԱՆԻ',
        previewHeadline: 'Ավելի հստակ ներկայություն։',
        previewDescription: 'Մտածված թվային փորձառություն՝ ձևավորված քո բիզնեսի նպատակների շուրջ։',
        previewButton: 'Տեսնել ավելին ↗',
        previewNote: 'Օրինակային նախադիտում · վերջնական դիզայնը կհստակեցվի պլանավորման ընթացքում'
    }
});


/* =========================================================
   START PROJECT — LEVEL 3 VISUAL / BRAND COPY
========================================================= */
Object.assign(translations.en.startProject, {
    typeHint: "Choose the website category that looks closest to what you want to create.",
    designHint: "Choose the visual direction that feels closest to your idea. These images are reference concepts, not fixed templates.",
    heroCameraHint: "DRAG TO ORBIT · SCROLL UP TO ZOOM IN",
    heroScrollHint: "SCROLL DOWN TO ZOOM OUT · SHIFT + WHEEL TO PAGE-SCROLL",
    heroControlHint: "SCROLL TO EXPLORE THE GALAXY · DRAG TO CHANGE ANGLE",
    heroDiveButton: "EXPLORE THE CORE ↗",
    heroResetView: "RESET VIEW",
    bonusKicker: "COMPLIMENTARY PROJECT STARTER",
    bonusTitle: "A clearer first step, included.",
    bonusIntro: "Every completed brief receives a first-pass project outline after review: a visual direction, key feature map and suggested build path.",
    bonusVisual: "Visual direction",
    bonusVisualText: "A practical starting point based on your chosen references.",
    bonusBlueprint: "Feature blueprint",
    bonusBlueprintText: "A structured overview of pages, functions and priorities.",
    bonusNext: "Recommended next steps",
    bonusNextText: "A suggested route from idea to a confirmed project scope.",
    bonusFootnote: "Included with the project brief review. Final scope, price and delivery schedule are confirmed separately.",
    codexTitle: "SECURITY-MINDED DEVELOPMENT",
    codexText: "Security controls are implemented and reviewed by KNOWME Studio, with Codex-assisted development.",
    codexStatus: "DEVELOPED BY KNOWME · REVIEWED BY CODEX"
});

Object.assign(translations.ru.startProject, {
    typeHint: "Выберите категорию сайта, которая больше всего похожа на желаемый результат.",
    designHint: "Выберите визуальное направление, близкое вашей идее. Изображения служат примерами, а не готовыми шаблонами.",
    heroCameraHint: "ТЯНИТЕ ДЛЯ ОБЗОРА · КОЛЕСО ВВЕРХ — ПРИБЛИЖЕНИЕ",
    heroScrollHint: "КОЛЕСО ВНИЗ — ОТДАЛЕНИЕ · SHIFT + КОЛЕСО — ПРОКРУТКА СТРАНИЦЫ",
    heroControlHint: "ИССЛЕДУЙТЕ ГАЛАКТИКУ КОЛЕСОМ · МЕНЯЙТЕ УГОЛ ПЕРЕТАСКИВАНИЕМ",
    heroDiveButton: "К ЯДРУ ЧЁРНОЙ ДЫРЫ ↗",
    heroResetView: "СБРОСИТЬ ВИД",
    bonusKicker: "БОНУС ДЛЯ СТАРТА ПРОЕКТА",
    bonusTitle: "Более понятный первый шаг — уже включён.",
    bonusIntro: "После рассмотрения заполненного брифа вы получите предварительный план проекта: визуальное направление, карту функций и рекомендуемый путь разработки.",
    bonusVisual: "Визуальное направление",
    bonusVisualText: "Практическая отправная точка на основе выбранных вами примеров.",
    bonusBlueprint: "Карта функций",
    bonusBlueprintText: "Структурированный обзор страниц, возможностей и приоритетов.",
    bonusNext: "Следующие шаги",
    bonusNextText: "Рекомендуемый путь от идеи до согласованного объёма проекта.",
    bonusFootnote: "Включено в рассмотрение брифа. Итоговый объём, цена и сроки подтверждаются отдельно.",
    codexTitle: "РАЗРАБОТКА С УЧЁТОМ БЕЗОПАСНОСТИ",
    codexText: "Меры безопасности реализует и проверяет KNOWME Studio с поддержкой Codex в процессе разработки.",
    codexStatus: "РАЗРАБОТАНО KNOWME · ПРОВЕРЕНО CODEX"
});

Object.assign(translations.hy.startProject, {
    typeHint: "Ընտրիր կայքի այն տեսակը, որի օրինակն ամենամոտն է քո պատկերացրած արդյունքին։",
    designHint: "Ընտրիր քո գաղափարին ամենամոտ տեսողական ուղղությունը։ Նկարները օրինակներ են, ոչ թե անփոփոխ պատրաստի ձևանմուշներ։",
    heroCameraHint: "ՔԱՇԻՐ՝ ՊՏՏԵԼՈՒ ՀԱՄԱՐ · ՎԵՐԵՎ՝ ՄՈՏԵՆԱԼ",
    heroScrollHint: "ՆԵՐՔԵՎ՝ ՀԵՌԱՆԱԼ · SHIFT + WHEEL՝ ԷՋԸ ՈԼՈՐԵԼՈՒ ՀԱՄԱՐ",
    heroControlHint: "ԱՆՑԻՐ ԳԱԼԱԿՏԻԿԱՅՈՎ՝ SCROLL-ՈՎ · ՓՈԽԻՐ ԱՆԿՅՈՒՆԸ՝ ՔԱՇԵԼՈՎ",
    heroDiveButton: "ՄՈՏԵՆԱԼ ՍԵՎ ԽՈՌՈՉԻՆ ↗",
    heroResetView: "ՎԵՐԱԿԱՆԳՆԵԼ ՏԵՍՔԸ",
    bonusKicker: "ՆԱԽԱԳԾԻ ՍԿՍՆԱԿԱՆ ԲՈՆՈՒՍ",
    bonusTitle: "Ավելի հստակ մեկնարկ՝ ներառված։",
    bonusIntro: "Լրացված հայտի ուսումնասիրությունից հետո կստանաս նախագծի նախնական պլան՝ տեսողական ուղղությամբ, հիմնական ֆունկցիաների քարտեզով և առաջարկվող իրականացման ճանապարհով։",
    bonusVisual: "Տեսողական ուղղություն",
    bonusVisualText: "Գործնական մեկնարկ՝ քո ընտրած օրինակների հիման վրա։",
    bonusBlueprint: "Ֆունկցիաների քարտեզ",
    bonusBlueprintText: "Էջերի, հնարավորությունների և առաջնահերթությունների կառուցված ամփոփում։",
    bonusNext: "Հաջորդ քայլերը",
    bonusNextText: "Գաղափարից մինչև նախագծի համաձայնեցված ծավալ տանող առաջարկվող ուղի։",
    bonusFootnote: "Ներառված է հայտի նախնական ուսումնասիրության մեջ։ Վերջնական ծավալը, արժեքը և ժամկետները համաձայնեցվում են առանձին։",
    codexTitle: "ԱՆՎՏԱՆԳՈՒԹՅԱՆԸ ԿԵՆՏՐՈՆԱՑԱԾ ՄՇԱԿՈՒՄ",
    codexText: "Անվտանգության մեխանիզմները ներդրվում և վերանայվում են KNOWME Studio-ի կողմից՝ Codex-ի աջակցությամբ մշակման ընթացքում։",
    codexStatus: "ՄՇԱԿՎԱԾ Է KNOWME-Ի ԿՈՂՄԻՑ · ՍՏՈՒԳՎԱԾ Է CODEX-Ի ԿՈՂՄԻՑ"
});


translations.en.aiConnections = {
    documentTitle: "AI Connections | KNOWME Studio",
    agentCreated: "Internal agent created.",
    agentUpdated: "Internal agent settings saved.",
    agentManager: {
        kicker: "KNOWME STUDIO · AGENT WORKSPACE", title: "Agent Manager", lead: "Create internal agents and manage external MCP clients for your verified projects.",
        total: "Total agents", internal: "Internal agents", external: "External connections", connected: "Connected", authorized: "Authorized", pending: "Pending approval", attention: "Needs attention",
        createTitle: "Create internal KNOWME agent", createLead: "Choose a model, project, tools and execution limits.", name: "Agent name", description: "Description", role: "Role", model: "OpenRouter model", language: "Default language", instructions: "Agent instructions", projects: "Project access", noProjects: "Verify a project to grant it to an internal agent.", tools: "Enabled tools", toolHint: "Tool permissions are checked against each project's verified scopes.",
        writeApproval: "Write approval policy", approvalRequired: "Ask before each write", approvalOptional: "Allow reversible draft writes", maxCalls: "Maximum tool calls per task", maxDuration: "Maximum task duration (seconds)", dailyTokens: "Daily token limit", projectContext: "Project context", conversationContext: "Conversation context", enabled: "Enabled", disabled: "Disabled", createButton: "Create agent",
        yourAgents: "Your agents", cardHint: "Edit access, permissions and agent instructions.", active: "Active", agentStatus: "Agent status", save: "Save settings", delete: "Delete agent", lastActivity: "Last activity:", noActivity: "No activity yet", empty: "No internal agents yet. Create one to enable authorized tool execution in Start Project chat.",
        externalTitle: "External MCP clients", externalLead: "Clients connect to KNOWME. Authorization alone is not shown as connected; a successful authenticated MCP request is required.", notConnected: "Not connected", statuses: { not_configured: "Not configured", authorized: "Authorized · waiting for first MCP request", connected: "Connected", connection_error: "Connection error", revoked: "Revoked" },
        chatgptSteps: "In ChatGPT, add a custom remote MCP app from Apps/Connectors using the endpoint below, then authorize it with the email you verified for your KNOWME Agent account. It can differ from the project contact email.", claudeSteps: "In Claude, add a remote MCP connector in Integrations, enter the KNOWME endpoint and complete OAuth in the browser.", cursorSteps: "In Grok Build, open Customize > MCPs and add KNOWME as a remote MCP server, or merge the JSON below into the supported mcp.json configuration. Keep existing entries, save, and restart Grok Build if you edited mcp.json. Complete OAuth when prompted.", otherSteps: "Use the MCP Streamable HTTP endpoint with OAuth 2.1 Authorization Code + PKCE. Discover scopes and endpoints from KNOWME OAuth metadata.",
        connectionGuide: "Connection guide", copyConfig: "Copy Grok Build configuration", mcpEndpoint: "KNOWME MCP endpoint", endpointNote: "The endpoint address is public; access still requires a user grant and scoped token.", copyEndpoint: "Copy endpoint", lastSuccess: "Last successful MCP call", connectionError: "Connection error", recentActivity: "Recent agent activity", copied: "Copied to clipboard.", copyFailed: "Could not copy. Select and copy the endpoint manually."
    },
    metaDescription: "Connect an external AI agent to a verified KNOWME website project with project-scoped permissions.",
    eyebrow: "KNOWME STUDIO · EXTERNAL AI",
    languageSelection: "Language selection",
    titleAuthenticated: "AI Connections",
    titleGuest: "Connect an AI agent to your project",
    selectedBefore: "Selected AI workspace:",
    selectedAfter: "You can change this choice before connecting.",
    clientLabels: { chatgpt: "ChatGPT", claude: "Claude", cursor: "Grok Build", other: "Other AI agent" },
    verifiedEmail: "Verified Agent account email:",
    agentAccountEmail: "Agent account email:",
    newProjectClaimHeading: "Connect a project with a separate Agent email",
    newProjectClaimLead: "Choose the project you just submitted and enter the email where you want to receive the verification link. This can be different from the project's contact email.",
    claimProjectLabel: "Project",
    sendAgentVerification: "Send verification to this email →",
    legacyClaimHeading: "Already submitted a project earlier?",
    legacyClaimLead: "For older project requests that were not submitted in this browser session, enter the original project contact email. After ownership is verified, you can use that email as your Agent account address.",
    identityLead: ". Connect your preferred AI assistant to the website projects you choose and review its work inside KNOWME.",
    unavailable: "External AI connections are temporarily disabled by KNOWME Studio. Your verified project remains saved.",
    projectsHeading: "Your verified projects",
    openWorkspace: "Open live workspace →",
    openStartChat: "Open this project's Start Project chat ↗",
    startChatHint: " to see the agent connection associated with this verified project.",
    design: "Design:",
    approvedPermissions: "Approved permissions:",
    publishedWebsite: "Published website:",
    deploymentStatus: "Deployment status:",
    sketchfabHeading: "Sketchfab 3D library",
    connectedSketchfab: "Connected Sketchfab account:",
    disconnectSketchfab: "Disconnect Sketchfab",
    modelLicense: "Owner-selected Sketchfab model · license will be verified on import.",
    importModel: "Import into this project →",
    creator: "Creator:",
    viewSketchfab: "View on Sketchfab",
    noModels: "No Sketchfab models are selected for this project yet. Add them in Start Project.",
    connectSketchfabLead: "Connect your own Sketchfab account to import the models you selected in Start Project. Imported models become available to your connected AI agent.",
    connectSketchfab: "Connect Sketchfab →",
    sketchfabNotConfigured: "Sketchfab OAuth is not configured yet. The public model picker is available, but importing requires KNOWME's registered Sketchfab app.",
    revokeProject: "Revoke all AI access to this project",
    noProjects: "No KNOWME project is connected to this Agent account yet. Submit a website brief, choose your Agent email and verify it to link the project.",
    startProject: "Start a website project",
    connectWorkspaceHeading: "Connect your AI workspace",
    connectWorkspaceLead: "Open the external tools or MCP connection settings in the AI app you selected. Add the KNOWME connection address below, complete sign-in, then choose your project and approve the actions you want to allow. The exact setup steps depend on the AI app.",
    endpointLabel: "KNOWME MCP endpoint",
    stepAdd: "Add the KNOWME connection address in your AI app's external-tools settings.",
    stepSignIn: "Sign in with the email address you verified for your KNOWME Agent account. It can differ from the project contact email.",
    stepAuthorize: "Choose the project and approve the actions you want to allow, then ask your agent to build the website.",
    agentCapabilities: "A connected agent can read the project brief, create website drafts, find approved 3D assets and return the result to your private KNOWME workspace. Public publishing runs only after your approval and only for validated static websites on the configured production host.",
    clientsHeading: "Connected AI clients",
    projectLabel: "Project",
    projectOption: "Project request #{id} — {type} / {style}",
    projectTypes: { business: "Business website", portfolio: "Portfolio", ecommerce: "Online store", landing: "Landing page", webapp: "Web application", other: "Other" },
    designStyles: { modern: "Modern", minimal: "Minimal", corporate: "Corporate", luxury: "Luxury", creative: "Creative", futuristic: "Futuristic", reference: "Reference-based" },
    deployment: { deploying: "Publishing", waiting_configuration: "Waiting for configuration", deployment_failed: "Publication failed" },
    disconnectClient: "Disconnect this AI",
    noClient: "No AI client is connected yet.",
    reviewApprovals: "Review approvals",
    viewActivity: "View AI activity",
    signOut: "Sign out of this browser",
    guestLead: "Connect the AI assistant you prefer to a KNOWME website project. Your assistant can help create and improve the website inside KNOWME, while you stay in control of project access and publication.",
    disabledGuest: "External Agent connections are not enabled on this KNOWME deployment yet. You can still create and preview your website with the KNOWME AI Builder. This connection area will become available when the secure Agent service is configured.",
    step1Title: "Submit your brief",
    step1Text: "Use Start Project and enter the email address you own.",
    step2Title: "Verify ownership",
    step2Text: "Open the one-time link sent after submission.",
    step3Title: "Connect your AI",
    step3Text: "Authorize the client and select the project and scopes.",
    loginEmailLabel: "Email for your existing KNOWME Agent account",
    emailPlaceholder: "you@example.com",
    sendLoginLink: "Email me a sign-in link →",
    claimHeading: "Already submitted a project?",
    claimLead: "For older project requests that were not submitted in this browser session, enter the original project contact email. After ownership is verified, you can use that email as your Agent account address.",
    claimEmailLabel: "Original project contact email",
    sendClaimLink: "Send project verification link →",
    securityNote: "You choose which project to connect and can disconnect an AI workspace whenever you need.",
    flashLoginSent: "If this email belongs to a verified KNOWME Agent account, a one-time sign-in link has been sent.",
    flashClaimSent: "If this is the original contact email for one or more older KNOWME project requests, an Agent verification link will be sent to this address. Check your inbox and spam folder.",
    flashSignedOut: "You have signed out of this browser.",
    flashClientDisconnected: "The AI connection has been disconnected.",
    flashProjectRevoked: "All AI access to this project has been revoked.",
    flashSketchfabNotConfigured: "Sketchfab sign-in is not configured by KNOWME Studio yet.",
    flashSketchfabEncryptionMissing: "Sketchfab token encryption is not configured. Please contact KNOWME Studio.",
    flashSketchfabCancelled: "Sketchfab authorization was cancelled.",
    flashSketchfabConnected: "Your Sketchfab account is connected to this project.",
    flashSketchfabConnectFailed: "Could not connect Sketchfab. Check the app registration and try again.",
    flashSketchfabImported: "The Sketchfab model was imported and is now available to your AI agent and website preview.",
    flashSketchfabImportFailed: "Sketchfab model import failed. Check that the model is available and its license permits import, then try again.",
    flashSketchfabDisconnected: "Sketchfab has been disconnected from this KNOWME project. Previously imported assets remain with their license attribution.",
    oauthLoginTitle: "Connect your AI to KNOWME",
    oauthConsentTitle: "Authorize AI Agent — KNOWME",
    oauthLoginLead: "Enter the email address for your KNOWME Agent account. It can be different from your project's contact email.",
    existingAgentHeading: "Already have a KNOWME Agent account?",
    projectEmail: "Agent account email",
    oauthSendLogin: "Send sign-in link",
    verifyEmailFirst: "Verify the email address you selected for your Agent account. It does not have to be your project contact email.",
    oauthLoginDeliveryError: "Email delivery is temporarily unavailable. Please try again later.",
    oauthVerifyTitle: "Confirm sign-in",
    verifyProjectTitle: "Confirm your email",
    verifyProjectLead: "Confirm the email address you chose for your KNOWME Agent account linked to project #{id}. This does not change the project contact email. The confirmation prevents email security scanners from consuming the one-time link automatically.",
    verifyProjectButton: "Verify Agent email and connect project",
    oauthVerifyLead: "Click below to finish signing in to KNOWME Studio. This step prevents link scanners from consuming your one-time sign-in link.",
    continueKnowme: "Continue to KNOWME",
    emailSentTitle: "Check your email",
    emailSentBody: "If this email belongs to a verified KNOWME Agent account, a one-time sign-in link has been sent.",
    invalidLoginLink: "This sign-in link is invalid, expired or already used.",
    invalidVerifyLink: "This verification link is invalid, expired or already used.",
    invalidProjectClaim: "Enter a valid project request and email address.",
    claimRequestGeneric: "If you are authorized to connect this project, a verification message will be sent to the email address you entered.",
    claimEmailUnavailable: "Email delivery is temporarily unavailable. Please contact KNOWME Studio.",
    identityUnavailable: "This KNOWME identity is unavailable.",
    noVerifiedProject: "No KNOWME project is connected to this Agent account.",
    verifyThenStart: "Submit a Start Project request, then verify the Agent email you want to use for that project.",
    authorizeTitle: "Authorize",
    authorizeClient: "Authorize {client}",
    authorizeLead: "This external AI client is requesting access to one KNOWME project. Choose the project and approve only the permissions you want to grant.",
    chooseProject: "Project",
    requestedPermissions: "Requested permissions",
    permissionWarning: "Do not approve permissions you do not understand. You can revoke the connection later from KNOWME Integrations.",
    approvePermissions: "Approve selected permissions",
    scopes: {
        "projects:read": "View project details and the project brief.",
        "sites:read": "View website drafts and previews.",
        "sites:write": "Create and update private website drafts.",
        "assets:read": "View approved 3D assets for this project.",
        "assets:write": "Add approved 3D assets to this project.",
        "preview:read": "View the private website preview.",
        "publish:request": "Request publication approval. This permission does not publish a website by itself.",
        "offline_access": "Keep the connection active by securely refreshing access tokens."
    },
    validation: {
        emailRequired: "Enter your email address.",
        emailInvalid: "Enter a valid email address."
    }
};

translations.hy.aiConnections = {
    documentTitle: "AI կապեր | KNOWME Studio",
    agentCreated: "Ներքին գործակալը ստեղծվեց։",
    agentUpdated: "Ներքին գործակալի կարգավորումները պահպանվեցին։",
    agentManager: {
        kicker: "KNOWME STUDIO · ԳՈՐԾԱԿԱԼՆԵՐԻ ԱՇԽԱՏԱՏԱՐԱԾՔ", title: "Գործակալների կառավարում", lead: "Ստեղծեք ներքին գործակալներ և կառավարեք արտաքին MCP հաճախորդների կապերը հաստատված նախագծերի համար։",
        total: "Գործակալներ ընդամենը", internal: "Ներքին գործակալներ", external: "Արտաքին կապեր", connected: "Միացված", authorized: "Թույլատրված", pending: "Սպասող հաստատում", attention: "Ուշադրություն է պետք",
        createTitle: "Ստեղծել KNOWME ներքին գործակալ", createLead: "Ընտրեք մոդել, նախագիծ, գործիքներ և կատարման սահմանաչափեր։", name: "Գործակալի անուն", description: "Նկարագրություն", role: "Դեր", model: "OpenRouter մոդել", language: "Լռելյայն լեզու", instructions: "Գործակալի հրահանգներ", projects: "Նախագծերի հասանելիություն", noProjects: "Ներքին գործակալին նախագիծ տալու համար նախ հաստատեք այն։", tools: "Միացված գործիքներ", toolHint: "Գործիքների թույլտվությունները ստուգվում են յուրաքանչյուր նախագծի հաստատված շրջանակների հիման վրա։",
        writeApproval: "Գրելու հաստատման կանոն", approvalRequired: "Հարցնել յուրաքանչյուր փոփոխությունից առաջ", approvalOptional: "Թույլատրել հետարկվող սևագրերի փոփոխությունները", maxCalls: "Գործիքների առավելագույն կանչերը առաջադրանքում", maxDuration: "Առաջադրանքի առավելագույն տևողությունը (վայրկյան)", dailyTokens: "Օրական token սահմանաչափ", projectContext: "Նախագծի համատեքստ", conversationContext: "Զրույցի համատեքստ", enabled: "Միացված է", disabled: "Անջատված է", createButton: "Ստեղծել գործակալ",
        yourAgents: "Ձեր գործակալները", cardHint: "Փոխեք հասանելիությունը, թույլտվությունները և հրահանգները։", active: "Ակտիվ է", agentStatus: "Գործակալի կարգավիճակ", save: "Պահպանել կարգավորումները", delete: "Ջնջել գործակալը", lastActivity: "Վերջին գործողություն՝", noActivity: "Գործողություններ դեռ չկան", empty: "Ներքին գործակալներ չկան։ Ստեղծեք գործակալ՝ Start Project զրույցում թույլատրված գործիքներով աշխատելու համար։",
        externalTitle: "Արտաքին MCP հաճախորդներ", externalLead: "Հաճախորդները միանում են KNOWME-ին։ Միայն թույլտվությունը կապ չի համարվում․ պետք է հաջողվի նույնականացված MCP հարցումը։", notConnected: "Միացված չէ", statuses: { not_configured: "Կարգավորված չէ", authorized: "Թույլատրված է · սպասում է առաջին MCP հարցմանը", connected: "Միացված է", connection_error: "Կապի սխալ", revoked: "Չեղարկված է" },
        chatgptSteps: "ChatGPT-ում Apps/Connectors բաժնից ավելացրեք անհատական հեռակա MCP հավելվածը՝ ստորև նշված հասցեով, ապա մուտք գործեք KNOWME Agent հաշվի հաստատված էլ․ փոստով։ Այն կարող է տարբերվել նախագծի կապի էլ․ փոստից։", claudeSteps: "Claude-ում Integrations բաժնում ավելացրեք հեռակա MCP միակցիչը, մուտքագրեք KNOWME հասցեն և ավարտեք OAuth թույլտվությունը։", cursorSteps: "Grok Build-ում բացեք Customize > MCPs բաժինը և ավելացրեք KNOWME-ը որպես հեռակա MCP սերվեր կամ ստորևի JSON գրառումը միավորեք աջակցվող mcp.json կազմաձևի հետ։ Պահպանեք առկա գրառումները, պահեք ֆայլը և անհրաժեշտության դեպքում վերագործարկեք Grok Build-ը։ Ավարտեք OAuth մուտքը, եթե պահանջվի։", otherSteps: "Օգտագործեք MCP Streamable HTTP հասցեն և OAuth 2.1 Authorization Code + PKCE։ Շրջանակներն ու հասցեները հասանելի են KNOWME OAuth մետատվյալներում։",
        connectionGuide: "Միացման ուղեցույց", copyConfig: "Պատճենել Grok Build կազմաձևը", mcpEndpoint: "KNOWME MCP հասցե", endpointNote: "Հասցեն հանրային է․ մուտքի համար միևնույն է պահանջվում է օգտվողի թույլտվություն և սահմանափակ token։", copyEndpoint: "Պատճենել հասցեն", lastSuccess: "Վերջին հաջող MCP հարցումը", connectionError: "Կապի սխալ", recentActivity: "Գործակալների վերջին գործողությունները", copied: "Պատճենվեց։", copyFailed: "Չհաջողվեց պատճենել։ Ընտրեք և պատճենեք հասցեն ձեռքով։"
    },
    metaDescription: "Միացրեք արտաքին AI գործակալը KNOWME-ի հաստատված կայքի նախագծին՝ նախագծի շրջանակով սահմանափակված թույլտվություններով։",
    eyebrow: "KNOWME STUDIO · ԱՐՏԱՔԻՆ AI",
    languageSelection: "Լեզվի ընտրություն",
    titleAuthenticated: "AI կապեր",
    titleGuest: "Միացրեք AI գործակալը ձեր նախագծին",
    selectedBefore: "Ընտրված AI միջավայր՝",
    selectedAfter: "Միանալուց առաջ կարող եք փոխել այս ընտրությունը։",
    clientLabels: { chatgpt: "ChatGPT", claude: "Claude", cursor: "Grok Build", other: "Այլ AI գործակալ" },
    verifiedEmail: "Հաստատված Agent հաշվի էլ․ փոստ՝",
    agentAccountEmail: "Agent հաշվի էլ․ փոստ",
    newProjectClaimHeading: "Նախագիծը կապել առանձին Agent էլ․ փոստի հետ",
    newProjectClaimLead: "Ընտրեք հենց նոր ուղարկած նախագիծը և մուտքագրեք այն էլ․ փոստը, ուր ցանկանում եք ստանալ հաստատման հղումը։ Այն կարող է տարբերվել նախագծի կապի էլ․ փոստից։",
    claimProjectLabel: "Նախագիծ",
    sendAgentVerification: "Հաստատման հղումն ուղարկել այս հասցեին →",
    legacyClaimHeading: "Ավելի վաղ արդեն նախագի՞ծ եք ուղարկել",
    legacyClaimLead: "Այն հին հայտերի համար, որոնք չեն ուղարկվել այս դիտարկչի ընթացիկ աշխատաշրջանում, մուտքագրեք նախագծի սկզբնական կապի էլ․ փոստը։ Սեփականությունը հաստատելուց հետո այդ հասցեն կօգտագործվի որպես Agent հաշվի հասցե։",
    identityLead: "։ Միացրեք ձեր նախընտրած AI օգնականը ձեր ընտրած կայքի նախագծերին և ստուգեք դրա աշխատանքը KNOWME-ում։",
    unavailable: "KNOWME Studio-ն ժամանակավորապես անջատել է արտաքին AI կապերը։ Ձեր հաստատված նախագիծը պահպանված է։",
    projectsHeading: "Ձեր հաստատված նախագծերը",
    openWorkspace: "Բացել աշխատանքային միջավայրը →",
    openStartChat: "Բացել այս նախագծի «Սկսել նախագիծը» զրույցը ↗",
    startChatHint: "՝ այս հաստատված նախագծին միացված գործակալի տվյալները տեսնելու համար։",
    design: "Դիզայն՝",
    approvedPermissions: "Հաստատված թույլտվություններ՝",
    publishedWebsite: "Հրապարակված կայք՝",
    deploymentStatus: "Տեղակայման վիճակ՝",
    sketchfabHeading: "Sketchfab-ի 3D գրադարան",
    connectedSketchfab: "Միացված Sketchfab հաշիվ՝",
    disconnectSketchfab: "Անջատել Sketchfab-ը",
    modelLicense: "Սեփականատիրոջ ընտրած Sketchfab մոդել․ ներմուծելիս ստուգվելու է դրա լիցենզիան։",
    importModel: "Ներմուծել այս նախագիծ →",
    creator: "Հեղինակ՝",
    viewSketchfab: "Դիտել Sketchfab-ում",
    noModels: "Այս նախագծի համար Sketchfab-ի մոդելներ դեռ ընտրված չեն։ Ավելացրեք դրանք «Սկսել նախագիծը» բաժնում։",
    connectSketchfabLead: "Միացրեք ձեր Sketchfab հաշիվը՝ «Սկսել նախագիծը» բաժնում ընտրած մոդելները ներմուծելու համար։ Ներմուծված մոդելները հասանելի կլինեն միացված AI գործակալին։",
    connectSketchfab: "Միացնել Sketchfab-ը →",
    sketchfabNotConfigured: "Sketchfab OAuth-ը դեռ կարգավորված չէ։ Հանրային մոդելների ընտրիչը հասանելի է, սակայն ներմուծման համար պահանջվում է KNOWME-ում գրանցված Sketchfab հավելված։",
    revokeProject: "Չեղարկել այս նախագծի AI-ի բոլոր հասանելիությունները",
    noProjects: "Այս Agent հաշվին դեռ KNOWME նախագիծ միացված չէ։ Ուղարկեք կայքի հայտը, ընտրեք Agent էլ․ փոստը և հաստատեք այն՝ նախագիծը կապելու համար։",
    startProject: "Սկսել կայքի նախագիծ",
    connectWorkspaceHeading: "Միացրեք ձեր AI միջավայրը",
    connectWorkspaceLead: "Ձեր ընտրած AI հավելվածում բացեք արտաքին գործիքների կամ MCP կապի կարգավորումները։ Ավելացրեք ստորև նշված KNOWME հասցեն, մուտք գործեք, ապա ընտրեք նախագիծն ու հաստատեք թույլատրելի գործողությունները։ Կարգավորման ճշգրիտ քայլերը կախված են AI հավելվածից։",
    endpointLabel: "KNOWME MCP հասցե",
    stepAdd: "AI հավելվածի արտաքին գործիքների կարգավորումներում ավելացրեք KNOWME կապի հասցեն։",
    stepSignIn: "Մուտք գործեք KNOWME Agent հաշվի հաստատված էլ․ փոստով։ Այն կարող է տարբերվել նախագծի կապի հասցեից։",
    stepAuthorize: "Ընտրեք նախագիծը և թույլատրելի գործողությունները, ապա խնդրեք գործակալին կառուցել կայքը։",
    agentCapabilities: "Միացված գործակալը կարող է կարդալ նախագծի հայտը, ստեղծել կայքի սևագրեր, գտնել հաստատված 3D նյութեր և արդյունքը վերադարձնել ձեր անձնական KNOWME միջավայր։ Հանրային հրապարակումը կատարվում է միայն ձեր հաստատումից հետո և միայն կարգավորված արտադրական հոսթում՝ ստուգված ստատիկ կայքերի համար։",
    clientsHeading: "Միացված AI հաճախորդներ",
    projectLabel: "Նախագիծ",
    projectOption: "Նախագծի հայտ №{id} — {type} / {style}",
    projectTypes: { business: "Բիզնես կայք", portfolio: "Պորտֆոլիո", ecommerce: "Առցանց խանութ", landing: "Վայրէջքի էջ", webapp: "Վեբ հավելված", other: "Այլ" },
    designStyles: { modern: "Ժամանակակից", minimal: "Մինիմալիստական", corporate: "Կորպորատիվ", luxury: "Շքեղ", creative: "Ստեղծագործական", futuristic: "Ֆուտուրիստական", reference: "Օրինակի հիման վրա" },
    deployment: { deploying: "Հրապարակվում է", waiting_configuration: "Սպասում է կարգավորմանը", deployment_failed: "Հրապարակումը ձախողվեց" },
    disconnectClient: "Անջատել այս AI-ն",
    noClient: "Դեռ AI հաճախորդ միացված չէ։",
    reviewApprovals: "Ստուգել հաստատումները",
    viewActivity: "Դիտել AI-ի գործողությունները",
    signOut: "Դուրս գալ այս դիտարկիչից",
    guestLead: "Միացրեք ձեր նախընտրած AI օգնականը KNOWME կայքի նախագծին։ Օգնականը կարող է օգնել ստեղծել և բարելավել կայքը KNOWME-ում, իսկ նախագծի հասանելիությունն ու հրապարակումը կմնան ձեր վերահսկողության ներքո։",
    disabledGuest: "Այս KNOWME տեղակայման մեջ արտաքին գործակալների կապերը դեռ միացված չեն։ Դուք կարող եք ստեղծել և նախադիտել կայքը KNOWME AI Builder-ով։ Կապերի բաժինը հասանելի կդառնա, երբ ապահով Agent ծառայությունը կարգավորվի։",
    step1Title: "Ուղարկեք հայտը",
    step1Text: "Բացեք «Սկսել նախագիծը» և մուտքագրեք ձեզ պատկանող էլ․ փոստի հասցեն։",
    step2Title: "Հաստատեք հասցեի պատկանելությունը",
    step2Text: "Բացեք հայտից հետո ստացված մեկանգամյա հղումը։",
    step3Title: "Միացրեք AI-ն",
    step3Text: "Լիազորեք հաճախորդին և ընտրեք նախագիծն ու թույլտվությունների շրջանակը։",
    loginEmailLabel: "Ձեր առկա KNOWME Agent հաշվի էլ․ փոստը",
    emailPlaceholder: "you@example.com",
    sendLoginLink: "Ուղարկել մուտքի հղումն իմ էլ․ փոստին →",
    claimHeading: "Արդեն նախագի՞ծ եք ուղարկել։",
    claimLead: "Այն հին հայտերի համար, որոնք չեն ուղարկվել այս դիտարկչի ընթացիկ աշխատաշրջանում, մուտքագրեք նախագծի սկզբնական կապի էլ․ փոստը։ Սեփականությունը հաստատելուց հետո այդ հասցեն կօգտագործվի որպես Agent հաշվի հասցե։",
    claimEmailLabel: "Նախագծի սկզբնական կապի էլ․ փոստը",
    sendClaimLink: "Ուղարկել նախագծի հաստատման հղումը →",
    securityNote: "Դուք եք ընտրում միացվող նախագիծը և ցանկացած պահի կարող եք անջատել AI միջավայրը։",
    flashLoginSent: "Եթե այս հասցեն պատկանում է հաստատված KNOWME Agent հաշվի, մեկանգամյա մուտքի հղումն ուղարկվել է։",
    flashClaimSent: "Եթե սա հին KNOWME հայտերից մեկի սկզբնական կապի հասցեն է, Agent հաստատման հղումը կուղարկվի հենց այս հասցեին։ Ստուգեք մուտքային նամակներն ու սպամը։",
    flashSignedOut: "Դուք դուրս եք եկել այս դիտարկիչից։",
    flashClientDisconnected: "AI կապն անջատվել է։",
    flashProjectRevoked: "Այս նախագծի AI հասանելիության բոլոր թույլտվությունները չեղարկվել են։",
    flashSketchfabNotConfigured: "KNOWME Studio-ում Sketchfab մուտքը դեռ կարգավորված չէ։",
    flashSketchfabEncryptionMissing: "Sketchfab-ի token-ների կոդավորումը կարգավորված չէ։ Խնդրում ենք կապվել KNOWME Studio-ի հետ։",
    flashSketchfabCancelled: "Sketchfab-ի լիազորումը չեղարկվել է։",
    flashSketchfabConnected: "Ձեր Sketchfab հաշիվը միացված է այս նախագծին։",
    flashSketchfabConnectFailed: "Չհաջողվեց միացնել Sketchfab-ը։ Ստուգեք հավելվածի գրանցումը և կրկին փորձեք։",
    flashSketchfabImported: "Sketchfab մոդելը ներմուծվել է և այժմ հասանելի է ձեր AI գործակալին ու կայքի նախադիտմանը։",
    flashSketchfabImportFailed: "Չհաջողվեց ներմուծել Sketchfab մոդելը։ Ստուգեք դրա հասանելիությունն ու լիցենզիան, ապա կրկին փորձեք։",
    flashSketchfabDisconnected: "Sketchfab-ն անջատվել է այս KNOWME նախագծից։ Նախկինում ներմուծված նյութերն ու դրանց լիցենզիայի նշումները պահպանվել են։",
    oauthLoginTitle: "Միացրեք ձեր AI-ն KNOWME-ին",
    oauthConsentTitle: "Լիազորել AI գործակալին — KNOWME",
    oauthLoginLead: "Մուտքագրեք ձեր KNOWME Agent հաշվի էլ․ փոստը։ Այն կարող է տարբերվել նախագծի կապի էլ․ փոստից։",
    existingAgentHeading: "Արդեն ունե՞ք KNOWME Agent հաշիվ։",
    projectEmail: "Agent հաշվի էլ․ փոստ",
    oauthSendLogin: "Ուղարկել մուտքի հղումը",
    verifyEmailFirst: "Հաստատեք ձեր Agent հաշվի համար ընտրած էլ․ փոստը։ Այն պարտադիր չէ, որ լինի նախագծի կապի հասցեն։",
    oauthLoginDeliveryError: "Էլ․ նամակն առայժմ հնարավոր չէ ուղարկել։ Խնդրում ենք ավելի ուշ փորձել։",
    oauthVerifyTitle: "Հաստատել մուտքը",
    verifyProjectTitle: "Հաստատեք ձեր էլ․ փոստը",
    verifyProjectLead: "Հաստատեք այն հասցեն, որն ընտրել եք KNOWME №{id} նախագծի Agent հաշվի համար։ Նախագծի կապի էլ․ փոստը չի փոխվում։ Այս քայլը թույլ չի տալիս անվտանգության համակարգերին ինքնաբերաբար օգտագործել մեկանգամյա հղումը։",
    verifyProjectButton: "Հաստատել Agent էլ․ փոստը և միացնել նախագիծը",
    oauthVerifyLead: "Սեղմեք ստորև՝ KNOWME Studio մուտքն ավարտելու համար։ Այս քայլը թույլ չի տալիս հղումները ստուգող ավտոմատ համակարգերին օգտագործել մեկանգամյա հղումը։",
    continueKnowme: "Շարունակել դեպի KNOWME",
    emailSentTitle: "Ստուգեք ձեր էլ․ փոստը",
    emailSentBody: "Եթե այս հասցեն պատկանում է հաստատված KNOWME Agent հաշվի, մեկանգամյա մուտքի հղումն ուղարկվել է։",
    invalidLoginLink: "Մուտքի հղումն անվավեր է, ժամկետանց է կամ արդեն օգտագործվել է։",
    invalidVerifyLink: "Հաստատման հղումն անվավեր է, ժամկետանց է կամ արդեն օգտագործվել է։",
    invalidProjectClaim: "Մուտքագրեք նախագծի հայտի վավեր համարը և էլ․ փոստի հասցեն։",
    claimRequestGeneric: "Եթե դուք իրավասու եք միացնել այս նախագիծը, հաստատման հղումը կուղարկվի ձեր մուտքագրած էլ․ փոստի հասցեին։",
    claimEmailUnavailable: "Էլ․ նամակն առայժմ հնարավոր չէ ուղարկել։ Խնդրում ենք կապվել KNOWME Studio-ի հետ։",
    identityUnavailable: "Այս KNOWME հաշիվն անհասանելի է։",
    noVerifiedProject: "Այս Agent հաշվին KNOWME նախագիծ միացված չէ։",
    verifyThenStart: "Ուղարկեք «Սկսել նախագիծը» հայտը, ապա հաստատեք այն Agent էլ․ փոստը, որն ուզում եք օգտագործել այդ նախագծի համար։",
    authorizeTitle: "Լիազորել",
    authorizeClient: "Լիազորել՝ {client}",
    authorizeLead: "Այս արտաքին AI հաճախորդը մուտք է խնդրում մեկ KNOWME նախագծի համար։ Ընտրեք նախագիծը և հաստատեք միայն այն թույլտվությունները, որոնք ցանկանում եք տրամադրել։",
    chooseProject: "Նախագիծ",
    requestedPermissions: "Հայցվող թույլտվություններ",
    permissionWarning: "Մի հաստատեք ձեզ անհասկանալի թույլտվությունները։ Հետագայում կարող եք չեղարկել կապը KNOWME ինտեգրումների էջից։",
    approvePermissions: "Հաստատել ընտրված թույլտվությունները",
    scopes: {
        "projects:read": "Դիտել նախագծի տվյալներն ու հայտը։",
        "sites:read": "Դիտել կայքի սևագրերն ու նախադիտումները։",
        "sites:write": "Ստեղծել և թարմացնել կայքի անձնական սևագրերը։",
        "assets:read": "Դիտել այս նախագծի հաստատված 3D նյութերը։",
        "assets:write": "Այս նախագծին ավելացնել հաստատված 3D նյութեր։",
        "preview:read": "Դիտել կայքի անձնական նախադիտումը։",
        "publish:request": "Հայցել հրապարակման հաստատում։ Այս թույլտվությունն ինքնին կայք չի հրապարակում։",
        "offline_access": "Թույլատրել կապը պահպանել՝ մուտքի token-ները անվտանգ թարմացնելով։"
    },
    validation: {
        emailRequired: "Մուտքագրեք ձեր էլ․ փոստի հասցեն։",
        emailInvalid: "Մուտքագրեք վավեր էլ․ փոստի հասցե։"
    }
};

translations.ru.aiConnections = {
    documentTitle: "Подключения ИИ | KNOWME Studio",
    agentCreated: "Внутренний агент создан.",
    agentUpdated: "Настройки внутреннего агента сохранены.",
    agentManager: {
        kicker: "KNOWME STUDIO · РАБОЧЕЕ ПРОСТРАНСТВО АГЕНТОВ", title: "Менеджер агентов", lead: "Создавайте внутренних агентов и управляйте внешними MCP-клиентами для подтверждённых проектов.",
        total: "Всего агентов", internal: "Внутренние агенты", external: "Внешние подключения", connected: "Подключён", authorized: "Разрешён", pending: "Ожидает подтверждения", attention: "Требует внимания",
        createTitle: "Создать внутреннего агента KNOWME", createLead: "Выберите модель, проект, инструменты и ограничения выполнения.", name: "Имя агента", description: "Описание", role: "Роль", model: "Модель OpenRouter", language: "Язык по умолчанию", instructions: "Инструкции агенту", projects: "Доступ к проектам", noProjects: "Сначала подтвердите проект, чтобы предоставить его внутреннему агенту.", tools: "Разрешённые инструменты", toolHint: "Разрешения проверяются по подтверждённым правам каждого проекта.",
        writeApproval: "Правило подтверждения изменений", approvalRequired: "Спрашивать перед каждой записью", approvalOptional: "Разрешить обратимые изменения черновика", maxCalls: "Максимум вызовов инструментов за задачу", maxDuration: "Максимальная длительность задачи (секунды)", dailyTokens: "Дневной лимит токенов", projectContext: "Контекст проекта", conversationContext: "Контекст разговора", enabled: "Включён", disabled: "Отключён", createButton: "Создать агента",
        yourAgents: "Ваши агенты", cardHint: "Настраивайте доступ, разрешения и инструкции.", active: "Активен", agentStatus: "Статус агента", save: "Сохранить настройки", delete: "Удалить агента", lastActivity: "Последнее действие:", noActivity: "Действий пока нет", empty: "Внутренних агентов пока нет. Создайте агента, чтобы запускать разрешённые инструменты в чате Start Project.",
        externalTitle: "Внешние MCP-клиенты", externalLead: "Клиенты подключаются к KNOWME. Одной авторизации недостаточно: требуется успешный аутентифицированный MCP-запрос.", notConnected: "Не подключён", statuses: { not_configured: "Не настроен", authorized: "Авторизован · ожидается первый MCP-запрос", connected: "Подключён", connection_error: "Ошибка подключения", revoked: "Отозван" },
        chatgptSteps: "В ChatGPT добавьте пользовательское удалённое MCP-приложение через Apps/Connectors, указав адрес ниже, затем войдите с подтверждённой почтой аккаунта Agent KNOWME. Она может отличаться от контактной почты проекта.", claudeSteps: "В Claude добавьте удалённый MCP-коннектор в Integrations, укажите адрес KNOWME и завершите OAuth в браузере.", cursorSteps: "В Grok Build откройте Customize > MCPs и добавьте KNOWME как удалённый MCP-сервер либо объедините приведённую ниже JSON-запись с поддерживаемой конфигурацией mcp.json. Сохраните существующие записи и перезапустите Grok Build, если редактировали mcp.json. Завершите OAuth, если появится запрос.", otherSteps: "Используйте MCP Streamable HTTP endpoint с OAuth 2.1 Authorization Code + PKCE. Области и адреса можно получить из метаданных OAuth KNOWME.",
        connectionGuide: "Инструкция по подключению", copyConfig: "Скопировать конфигурацию Grok Build", mcpEndpoint: "MCP endpoint KNOWME", endpointNote: "Адрес endpoint открыт; доступ всё равно требует разрешения пользователя и токена с ограниченной областью.", copyEndpoint: "Скопировать endpoint", lastSuccess: "Последний успешный MCP-запрос", connectionError: "Ошибка подключения", recentActivity: "Последние действия агентов", copied: "Скопировано.", copyFailed: "Не удалось скопировать. Выделите и скопируйте адрес вручную."
    },
    metaDescription: "Подключите внешнего ИИ-агента к подтверждённому проекту сайта KNOWME с разрешениями, ограниченными проектом.",
    eyebrow: "KNOWME STUDIO · ВНЕШНИЙ ИИ",
    languageSelection: "Выбор языка",
    titleAuthenticated: "Подключения ИИ",
    titleGuest: "Подключите ИИ-агента к проекту",
    selectedBefore: "Выбранная среда ИИ:",
    selectedAfter: "До подключения выбор можно изменить.",
    clientLabels: { chatgpt: "ChatGPT", claude: "Claude", cursor: "Grok Build", other: "Другой ИИ-агент" },
    verifiedEmail: "Подтверждённая почта аккаунта Agent:",
    agentAccountEmail: "Почта аккаунта Agent",
    newProjectClaimHeading: "Подключить проект с отдельной почтой Agent",
    newProjectClaimLead: "Выберите только что отправленный проект и укажите адрес, на который хотите получить ссылку подтверждения. Он может отличаться от контактной почты проекта.",
    claimProjectLabel: "Проект",
    sendAgentVerification: "Отправить подтверждение на эту почту →",
    legacyClaimHeading: "Вы отправляли проект ранее?",
    legacyClaimLead: "Для старых заявок, отправленных не в текущем сеансе браузера, укажите исходную контактную почту проекта. После подтверждения она будет использоваться как адрес аккаунта Agent.",
    identityLead: ". Подключите выбранного ИИ-помощника к нужным проектам сайтов и проверяйте его работу в KNOWME.",
    unavailable: "KNOWME Studio временно отключила внешние подключения ИИ. Ваш подтверждённый проект сохранён.",
    projectsHeading: "Ваши подтверждённые проекты",
    openWorkspace: "Открыть рабочую область →",
    openStartChat: "Открыть чат «Начать проект» для этого проекта ↗",
    startChatHint: " — здесь показано подключение агента, связанное с этим подтверждённым проектом.",
    design: "Дизайн:",
    approvedPermissions: "Разрешённые права:",
    publishedWebsite: "Опубликованный сайт:",
    deploymentStatus: "Статус публикации:",
    sketchfabHeading: "Библиотека 3D-моделей Sketchfab",
    connectedSketchfab: "Подключённый аккаунт Sketchfab:",
    disconnectSketchfab: "Отключить Sketchfab",
    modelLicense: "Модель Sketchfab выбрана владельцем; лицензия будет проверена при импорте.",
    importModel: "Импортировать в этот проект →",
    creator: "Автор:",
    viewSketchfab: "Открыть на Sketchfab",
    noModels: "Для этого проекта пока не выбраны модели Sketchfab. Добавьте их в разделе «Начать проект».",
    connectSketchfabLead: "Подключите свой аккаунт Sketchfab, чтобы импортировать модели, выбранные в разделе «Начать проект». Импортированные модели станут доступны подключённому ИИ-агенту.",
    connectSketchfab: "Подключить Sketchfab →",
    sketchfabNotConfigured: "OAuth для Sketchfab ещё не настроен. Публичный выбор моделей доступен, но для импорта требуется зарегистрированное приложение KNOWME в Sketchfab.",
    revokeProject: "Отозвать весь доступ ИИ к проекту",
    noProjects: "К этому аккаунту Agent ещё не подключён проект KNOWME. Отправьте заявку, выберите почту Agent и подтвердите её, чтобы связать проект.",
    startProject: "Начать проект сайта",
    connectWorkspaceHeading: "Подключите среду ИИ",
    connectWorkspaceLead: "Откройте настройки внешних инструментов или MCP-подключения в выбранном приложении ИИ. Добавьте адрес KNOWME ниже, войдите в систему, затем выберите проект и разрешите нужные действия. Точные шаги зависят от приложения ИИ.",
    endpointLabel: "Адрес MCP-сервера KNOWME",
    stepAdd: "Добавьте адрес подключения KNOWME в настройках внешних инструментов приложения ИИ.",
    stepSignIn: "Войдите с подтверждённой почтой аккаунта Agent KNOWME. Она может отличаться от контактной почты проекта.",
    stepAuthorize: "Выберите проект и разрешённые действия, затем попросите агента создать сайт.",
    agentCapabilities: "Подключённый агент может читать описание проекта, создавать черновики сайта, находить одобренные 3D-материалы и возвращать результат в вашу закрытую среду KNOWME. Публичная публикация выполняется только после вашего подтверждения и только для проверенных статических сайтов на настроенном производственном хосте.",
    clientsHeading: "Подключённые клиенты ИИ",
    projectLabel: "Проект",
    projectOption: "Заявка на проект №{id} — {type} / {style}",
    projectTypes: { business: "Бизнес-сайт", portfolio: "Портфолио", ecommerce: "Интернет-магазин", landing: "Целевая страница", webapp: "Веб-приложение", other: "Другое" },
    designStyles: { modern: "Современный", minimal: "Минималистичный", corporate: "Корпоративный", luxury: "Премиальный", creative: "Креативный", futuristic: "Футуристичный", reference: "По образцу" },
    deployment: { deploying: "Публикуется", waiting_configuration: "Ожидает настройки", deployment_failed: "Ошибка публикации" },
    disconnectClient: "Отключить этот ИИ",
    noClient: "Клиенты ИИ ещё не подключены.",
    reviewApprovals: "Проверить запросы на подтверждение",
    viewActivity: "Просмотреть действия ИИ",
    signOut: "Выйти из этого браузера",
    guestLead: "Подключите предпочитаемого ИИ-помощника к проекту сайта KNOWME. Помощник может создавать и улучшать сайт в KNOWME, а доступ к проекту и публикация остаются под вашим контролем.",
    disabledGuest: "В этом развёртывании KNOWME подключения внешних агентов пока не включены. Вы можете создать сайт и посмотреть его в AI Builder KNOWME. Этот раздел станет доступен после настройки защищённой службы Agent.",
    step1Title: "Отправьте описание проекта",
    step1Text: "Откройте «Начать проект» и укажите принадлежащий вам адрес почты.",
    step2Title: "Подтвердите владение почтой",
    step2Text: "Откройте одноразовую ссылку, отправленную после заявки.",
    step3Title: "Подключите ИИ",
    step3Text: "Авторизуйте клиент, выберите проект и разрешения.",
    loginEmailLabel: "Почта существующего аккаунта Agent KNOWME",
    emailPlaceholder: "you@example.com",
    sendLoginLink: "Отправить мне ссылку для входа →",
    claimHeading: "Уже отправили заявку на проект?",
    claimLead: "Для старых заявок, отправленных не в текущем сеансе браузера, укажите исходную контактную почту проекта. После подтверждения она будет использоваться как адрес аккаунта Agent.",
    claimEmailLabel: "Исходная контактная почта проекта",
    sendClaimLink: "Отправить ссылку подтверждения проекта →",
    securityNote: "Вы выбираете подключаемый проект и можете отключить среду ИИ в любое время.",
    flashLoginSent: "Если этот адрес принадлежит подтверждённому аккаунту Agent KNOWME, одноразовая ссылка для входа отправлена.",
    flashClaimSent: "Если это исходная контактная почта старой заявки KNOWME, ссылка подтверждения Agent будет отправлена на этот адрес. Проверьте входящие и папку со спамом.",
    flashSignedOut: "Вы вышли из этого браузера.",
    flashClientDisconnected: "Подключение ИИ отключено.",
    flashProjectRevoked: "Все разрешения ИИ для этого проекта отозваны.",
    flashSketchfabNotConfigured: "Вход в Sketchfab пока не настроен в KNOWME Studio.",
    flashSketchfabEncryptionMissing: "Шифрование токенов Sketchfab не настроено. Обратитесь в KNOWME Studio.",
    flashSketchfabCancelled: "Авторизация Sketchfab отменена.",
    flashSketchfabConnected: "Ваш аккаунт Sketchfab подключён к проекту.",
    flashSketchfabConnectFailed: "Не удалось подключить Sketchfab. Проверьте регистрацию приложения и повторите попытку.",
    flashSketchfabImported: "Модель Sketchfab импортирована и теперь доступна ИИ-агенту и предпросмотру сайта.",
    flashSketchfabImportFailed: "Не удалось импортировать модель Sketchfab. Проверьте её доступность и лицензию, затем повторите попытку.",
    flashSketchfabDisconnected: "Sketchfab отключён от проекта KNOWME. Ранее импортированные материалы и сведения об их лицензиях сохранены.",
    oauthLoginTitle: "Подключите ИИ к KNOWME",
    oauthConsentTitle: "Авторизация ИИ-агента — KNOWME",
    oauthLoginLead: "Укажите адрес почты аккаунта Agent KNOWME. Он может отличаться от контактной почты проекта.",
    existingAgentHeading: "Уже есть аккаунт Agent KNOWME?",
    projectEmail: "Почта аккаунта Agent",
    oauthSendLogin: "Отправить ссылку для входа",
    verifyEmailFirst: "Подтвердите адрес, выбранный для аккаунта Agent. Он не обязательно должен совпадать с контактной почтой проекта.",
    oauthLoginDeliveryError: "Письмо временно не удаётся отправить. Повторите попытку позже.",
    oauthVerifyTitle: "Подтвердите вход",
    verifyProjectTitle: "Подтвердите адрес почты",
    verifyProjectLead: "Подтвердите адрес, выбранный для аккаунта Agent, связанного с проектом KNOWME №{id}. Контактная почта проекта не изменится. Подтверждение не позволяет почтовым сканерам автоматически использовать одноразовую ссылку.",
    verifyProjectButton: "Подтвердить почту Agent и подключить проект",
    oauthVerifyLead: "Нажмите ниже, чтобы завершить вход в KNOWME Studio. Этот шаг не позволяет сканерам ссылок использовать одноразовую ссылку для входа.",
    continueKnowme: "Продолжить в KNOWME",
    emailSentTitle: "Проверьте почту",
    emailSentBody: "Если этот адрес принадлежит подтверждённому аккаунту Agent KNOWME, одноразовая ссылка для входа отправлена.",
    invalidLoginLink: "Ссылка для входа недействительна, срок её действия истёк или она уже использована.",
    invalidVerifyLink: "Ссылка подтверждения недействительна, срок её действия истёк или она уже использована.",
    invalidProjectClaim: "Укажите корректный номер заявки на проект и адрес почты.",
    claimRequestGeneric: "Если у вас есть право подключить этот проект, ссылка подтверждения будет отправлена на введённый вами адрес.",
    claimEmailUnavailable: "Письмо временно не удаётся отправить. Обратитесь в KNOWME Studio.",
    identityUnavailable: "Этот профиль KNOWME недоступен.",
    noVerifiedProject: "К этому аккаунту Agent не подключён проект KNOWME.",
    verifyThenStart: "Отправьте заявку «Начать проект», затем подтвердите почту Agent, которую хотите использовать для этого проекта.",
    authorizeTitle: "Авторизация",
    authorizeClient: "Авторизовать: {client}",
    authorizeLead: "Внешний клиент ИИ запрашивает доступ к одному проекту KNOWME. Выберите проект и разрешите только нужные права.",
    chooseProject: "Проект",
    requestedPermissions: "Запрошенные разрешения",
    permissionWarning: "Не разрешайте непонятные действия. Позже подключение можно отозвать в разделе интеграций KNOWME.",
    approvePermissions: "Разрешить выбранные действия",
    scopes: {
        "projects:read": "Просмотр сведений и описания проекта.",
        "sites:read": "Просмотр черновиков сайта и предпросмотра.",
        "sites:write": "Создание и изменение закрытых черновиков сайта.",
        "assets:read": "Просмотр одобренных 3D-материалов проекта.",
        "assets:write": "Добавление одобренных 3D-материалов в проект.",
        "preview:read": "Просмотр закрытого предпросмотра сайта.",
        "publish:request": "Запрос подтверждения публикации. Само это разрешение не публикует сайт.",
        "offline_access": "Сохранение подключения с безопасным обновлением токенов доступа."
    },
    validation: {
        emailRequired: "Укажите адрес почты.",
        emailInvalid: "Укажите корректный адрес почты."
    }
};

translations.en.aiConnections.agentManager.concurrentTasks = "Maximum concurrent tasks (1–4)";
translations.en.aiConnections.agentManager.scopeSummary = "Granted permissions:";
translations.en.aiConnections.agentManager.chatgptSteps = "For write tools, use ChatGPT Business or Enterprise/Edu on the web; workspace permissions may require an owner or admin to add the custom MCP app. Pro custom MCP access is limited to read/fetch. Create the app in Plugins, enter this endpoint, complete OAuth, and test a tool. ChatGPT mobile is not supported.";
translations.en.aiConnections.agentManager.claudeSteps = "In Claude, open Customize > Connectors > Add > Add custom connector, enter this endpoint, choose OAuth, and sign in with your verified KNOWME Agent account email. For Team or Enterprise, an owner may need to add the connector in Organization settings first.";
translations.en.aiConnections.agentManager.cursorSteps = "In Grok Build, open Customize > MCPs and add KNOWME as a remote MCP server, or merge the JSON below into mcp.json. Preserve existing entries, save, and restart Grok Build after editing mcp.json. Complete OAuth when prompted.";
translations.hy.aiConnections.agentManager.concurrentTasks = "Առավելագույն զուգահեռ առաջադրանքներ (1–4)";
translations.hy.aiConnections.agentManager.scopeSummary = "Տրված թույլտվություններ․";
translations.hy.aiConnections.agentManager.chatgptSteps = "Գրելու գործիքների համար օգտագործեք ChatGPT Business կամ Enterprise/Edu վեբ տարբերակը․ աշխատանքային տարածքի ադմինիստրատորը կարող է ավելացնել custom MCP հավելվածը։ Pro-ի custom MCP հասանելիությունը սահմանափակ է դիտմամբ և ստացմամբ։ Plugins բաժնում ստեղծեք հավելվածը, մուտքագրեք այս հասցեն, ավարտեք OAuth-ը և փորձարկեք գործիքը։ ChatGPT բջջային տարբերակը չի աջակցվում։";
translations.hy.aiConnections.agentManager.claudeSteps = "Claude-ում բացեք Customize > Connectors > Add > Add custom connector, մուտքագրեք այս հասցեն, ընտրեք OAuth-ը և մուտք գործեք KNOWME Agent հաշվի հաստատված էլ․ փոստով։ Team կամ Enterprise-ում սեփականատերը կարող է նախ ավելացնել կապը Organization settings-ում։";
translations.hy.aiConnections.agentManager.cursorSteps = "Grok Build-ում բացեք Customize > MCPs բաժինը և ավելացրեք KNOWME-ը որպես հեռակա MCP սերվեր կամ JSON գրառումը միավորեք mcp.json-ի հետ։ Պահպանեք առկա գրառումները, պահեք ֆայլը և խմբագրումից հետո վերագործարկեք Grok Build-ը։ Ավարտեք OAuth մուտքը, եթե պահանջվի։";
translations.ru.aiConnections.agentManager.concurrentTasks = "Максимум одновременных задач (1–4)";
translations.ru.aiConnections.agentManager.scopeSummary = "Выданные разрешения:";
translations.ru.aiConnections.agentManager.chatgptSteps = "Для инструментов записи используйте ChatGPT Business или Enterprise/Edu в веб-версии; для добавления пользовательского MCP-приложения могут потребоваться права администратора рабочей области. В Pro доступны только чтение и получение данных. Создайте приложение в Plugins, укажите этот адрес, завершите OAuth и проверьте инструмент. В мобильном ChatGPT это не поддерживается.";
translations.ru.aiConnections.agentManager.claudeSteps = "В Claude откройте Customize > Connectors > Add > Add custom connector, укажите этот адрес, выберите OAuth и войдите с подтверждённой почтой аккаунта Agent KNOWME. В планах Team и Enterprise владелец может сначала добавить connector в Organization settings.";
translations.ru.aiConnections.agentManager.cursorSteps = "В Grok Build откройте Customize > MCPs и добавьте KNOWME как удалённый MCP-сервер либо объедините JSON-запись с mcp.json. Сохраните существующие записи, сохраните файл и перезапустите Grok Build после его изменения. При запросе завершите OAuth.";

/* =========================================================
   ACTIVE SITE LANGUAGE
========================================================= */

Object.assign(translations.en.aiConnections, { agentDeleted: "Internal agent deleted." });
Object.assign(translations.hy.aiConnections, { agentDeleted: "Ներքին գործակալը ջնջվեց։" });
Object.assign(translations.ru.aiConnections, { agentDeleted: "Внутренний агент удалён." });

Object.assign(translations.en.aiConnections.agentManager, {
    temperature: "Temperature", maxOutputTokens: "Maximum output tokens", overviewLabel: "Agent overview",
    knowmeAccount: "KNOWME account", namePlaceholder: "Studio Builder", descriptionPlaceholder: "Build and refine project websites",
    rolePlaceholder: "Website development assistant", instructionsPlaceholder: "Objectives, design preferences, coding conventions and response language",
    activityStatuses: { success: "Succeeded", failure: "Failed", empty: "No result", pending_approval: "Waiting for approval", rejected: "Rejected", usage: "Usage recorded", cancelled: "Cancelled", cancel_requested: "Cancellation requested" },
    toolDescriptions: {
        get_project: "Read the authorized project brief and approved assets.", get_project_configuration: "Read the project configuration and design requirements.",
        get_website_draft: "Read the latest saved HTML, CSS and JavaScript draft.", get_website_structure: "Summarize website headings and sections.",
        inspect_html: "Inspect the current website HTML.", inspect_css: "Inspect the current stylesheet.", inspect_javascript: "Inspect the current website JavaScript.",
        create_website_draft: "Create a validated private website draft; this does not publish it.", update_website: "Update a validated website draft.",
        modify_existing_website: "Modify an existing website draft with validated files.", modify_existing_css: "Change existing CSS rules only; HTML and JavaScript stay unchanged.",
        validate_website: "Validate website files against KNOWME safety rules.", preview_website: "Open the private preview for the latest saved draft.",
        search_3d_assets: "Search approved 3D assets and models imported into this project.", get_3d_asset_details: "Read details for an approved project asset.",
        add_3d_asset: "Attach an approved 3D asset to this project.", get_project_status: "Check the latest draft and publication status.",
        save_project_changes: "Save a validated website draft to the private workspace.", create_deployment_preview: "Return a private preview link for the latest saved draft.",
        request_publish: "Request publication approval; the site is not published by this tool."
    }
});
Object.assign(translations.hy.aiConnections.agentManager, {
    temperature: "Ջերմաստիճան", maxOutputTokens: "Արդյունքի token-ների առավելագույն քանակը", overviewLabel: "Գործակալների ամփոփում",
    knowmeAccount: "KNOWME հաշիվ", namePlaceholder: "Studio Builder", descriptionPlaceholder: "Ստեղծել և կատարելագործել նախագծերի կայքերը",
    rolePlaceholder: "Կայքերի մշակման օգնական", instructionsPlaceholder: "Նպատակներ, դիզայնի նախընտրություններ, կոդավորման կանոններ և պատասխանի լեզու",
    maxDuration: "Առաջադրանքի առավելագույն տևողությունը (վայրկյան)",
    activityStatuses: { success: "Հաջողվել է", failure: "Չհաջողվեց", empty: "Արդյունք չկա", pending_approval: "Սպասում է հաստատման", rejected: "Մերժվել է", usage: "Օգտագործումը գրանցվել է", cancelled: "Չեղարկվել է", cancel_requested: "Չեղարկումը հարցված է" },
    toolDescriptions: {
        get_project: "Կարդալ թույլատրված նախագծի հայտը և հաստատված նյութերը։", get_project_configuration: "Կարդալ նախագծի կարգավորումներն ու դիզայնի պահանջները։",
        get_website_draft: "Կարդալ պահպանված HTML, CSS և JavaScript սևագիրը։", get_website_structure: "Ամփոփել կայքի վերնագրերն ու բաժինները։",
        inspect_html: "Ստուգել ընթացիկ կայքի HTML-ը։", inspect_css: "Ստուգել ընթացիկ ոճաթերթը։", inspect_javascript: "Ստուգել կայքի ընթացիկ JavaScript-ը։",
        create_website_draft: "Ստեղծել ստուգված մասնավոր կայքի սևագիր․ այն չի հրապարակվում։", update_website: "Թարմացնել ստուգված կայքի սևագիրը։",
        modify_existing_website: "Փոփոխել գործող կայքի սևագիրը՝ ստուգված ֆայլերով։", modify_existing_css: "Փոփոխել միայն գործող CSS կանոնները․ HTML-ը և JavaScript-ը չեն փոխվում։",
        validate_website: "Ստուգել կայքի ֆայլերը KNOWME-ի անվտանգության կանոններով։", preview_website: "Բացել վերջին պահպանված սևագրի մասնավոր նախադիտումը։",
        search_3d_assets: "Որոնել հաստատված 3D նյութերն ու նախագծում ներմուծված մոդելները։", get_3d_asset_details: "Կարդալ նախագծի հաստատված նյութի տվյալները։",
        add_3d_asset: "Կցել հաստատված 3D նյութը այս նախագծին։", get_project_status: "Ստուգել վերջին սևագիրն ու հրապարակման վիճակը։",
        save_project_changes: "Պահպանել ստուգված կայքի սևագիրը մասնավոր աշխատանքային տարածքում։", create_deployment_preview: "Վերադարձնել վերջին սևագրի մասնավոր նախադիտման հղումը։",
        request_publish: "Հարցնել հրապարակման հաստատում․ այս գործիքը կայքը չի հրապարակում։"
    }
});
Object.assign(translations.ru.aiConnections.agentManager, {
    temperature: "Температура", maxOutputTokens: "Максимум выходных токенов", overviewLabel: "Обзор агентов",
    knowmeAccount: "Аккаунт KNOWME", namePlaceholder: "Studio Builder", descriptionPlaceholder: "Создание и улучшение сайтов проектов",
    rolePlaceholder: "Помощник по разработке сайтов", instructionsPlaceholder: "Цели, предпочтения в дизайне, правила кода и язык ответа",
    activityStatuses: { success: "Успешно", failure: "Ошибка", empty: "Нет результата", pending_approval: "Ожидает подтверждения", rejected: "Отклонено", usage: "Использование учтено", cancelled: "Отменено", cancel_requested: "Запрошена отмена" },
    toolDescriptions: {
        get_project: "Прочитать разрешённое описание проекта и одобренные материалы.", get_project_configuration: "Прочитать настройки проекта и требования к дизайну.",
        get_website_draft: "Прочитать последний сохранённый черновик HTML, CSS и JavaScript.", get_website_structure: "Составить сводку заголовков и разделов сайта.",
        inspect_html: "Проверить текущий HTML сайта.", inspect_css: "Проверить текущую таблицу стилей.", inspect_javascript: "Проверить текущий JavaScript сайта.",
        create_website_draft: "Создать проверенный приватный черновик сайта; он не публикуется.", update_website: "Обновить проверенный черновик сайта.",
        modify_existing_website: "Изменить существующий черновик сайта проверенными файлами.", modify_existing_css: "Изменять только существующие правила CSS; HTML и JavaScript сохраняются.",
        validate_website: "Проверить файлы сайта по правилам безопасности KNOWME.", preview_website: "Открыть приватный предпросмотр последнего черновика.",
        search_3d_assets: "Найти одобренные 3D-ресурсы и модели, импортированные в проект.", get_3d_asset_details: "Прочитать сведения об одобренном ресурсе проекта.",
        add_3d_asset: "Добавить одобренный 3D-ресурс в проект.", get_project_status: "Проверить последний черновик и статус публикации.",
        save_project_changes: "Сохранить проверенный черновик сайта в приватном рабочем пространстве.", create_deployment_preview: "Вернуть приватную ссылку предпросмотра последнего черновика.",
        request_publish: "Запросить подтверждение публикации; этот инструмент не публикует сайт."
    }
});

Object.assign(translations.en.aiConnections.agentManager, {
    memoryEnabled: "Agent memory", previousTasks: "Reference previous task history",
    memoryText: "Private agent memory", memoryPlaceholder: "Owner-managed notes for this agent",
    memoryReset: "Reset and delete memory"
});
Object.assign(translations.hy.aiConnections.agentManager, {
    memoryEnabled: "Գործակալի հիշողություն", previousTasks: "Հղում կատարել նախորդ առաջադրանքներին",
    memoryText: "Գործակալի անձնական հիշողություն", memoryPlaceholder: "Սեփականատիրոջ կողմից կառավարվող նշումներ",
    memoryReset: "Մաքրել և ջնջել հիշողությունը"
});
Object.assign(translations.ru.aiConnections.agentManager, {
    memoryEnabled: "Память агента", previousTasks: "Ссылаться на предыдущие задачи",
    memoryText: "Личная память агента", memoryPlaceholder: "Заметки агента, которыми управляет владелец",
    memoryReset: "Сбросить и удалить память"
});

const agentWizardTranslations = {
    en: {
        wizardKicker: "KNOWME STUDIO · SECURE INTEGRATION", wizardTitle: "Add an agent", wizardChoose: "Choose an internal KNOWME agent or connect an external MCP client.", closeWizard: "Close",
        wizardStepType: "Type", wizardStepProvider: "Provider", wizardStepSetup: "Setup", wizardStepReview: "Review", internalChoice: "Internal KNOWME Agent", internalChoiceHint: "Runs inside Start Project with an OpenRouter model and the permissions you set.", externalChoice: "Connect External Agent", externalChoiceHint: "Configure an MCP client in its own app, then authorize a specific KNOWME project.", providerPrompt: "Select the external client you use", setupSummary: "This client connects to KNOWME through the public MCP server.",
        transportLabel: "Transport", transportValue: "Streamable HTTP", authLabel: "Authentication", authValue: "OAuth 2.1 Authorization Code with PKCE", protocolLabel: "Protocol", protocolValue: "Current SDK revision plus supported legacy clients",
        chatgptWizard: "In ChatGPT web, open Plugins, select + → Add custom MCP server, enter this public HTTPS endpoint, configure OAuth, review the risk notice and discovered tools, create it as a plugin, install it, then invoke KNOWME in a new chat. Business: admins/owners create and publish. Enterprise/Edu: admins control creation through RBAC; only admins/owners publish. Pro supports read/fetch only. Custom MCP is web only, not mobile.",
        claudeWizard: "Claude web, Cowork and Desktop support remote MCP connectors. Add one through Customize → Connectors → Add custom connector and complete OAuth. The server must be publicly reachable over HTTPS on port 443 from Anthropic cloud. Team/Enterprise owners may need to add the connector for the workspace. Claude Code can use: claude mcp add --transport http knowme ENDPOINT, then verify with /mcp.",
        cursorWizard: "In Grok Build, open Customize > MCPs and add KNOWME as a remote MCP server. Alternatively, merge the JSON entry below into your existing mcp.json file. Keep existing entries, save, and restart Grok Build if you edited mcp.json. Complete OAuth when prompted. This page documents the desktop Agents Window; the Grok Build Terminal UI uses a separate config.toml or grok mcp add workflow.",
        codexWizard: "In Codex CLI or its IDE extension, run `codex mcp add knowme --url ENDPOINT`, replace ENDPOINT with this URL, then run `codex mcp list` and complete OAuth if prompted. Workspace-managed Codex surfaces may use a different setup path, so use a client that explicitly supports remote MCP and OAuth.",
        otherWizard: "Configure your MCP-compatible client for Streamable HTTP at this endpoint. Use OAuth Authorization Code with PKCE and resource discovery. Do not put bearer tokens in project files. Complete OAuth, select one KNOWME project, review permissions, discover tools and test get_project.",
        openOfficialGuide: "Open official setup guide", serverCheckIdle: "Server availability has not been checked.", serverChecking: "Checking the configured server…", serverAvailable: "MCP health endpoint responded. This confirms availability only; it does not verify a client grant or connection.", serverUnavailable: "MCP health check failed. Check the public service, HTTPS and KNOWME_MCP_ALLOWED_ORIGINS; no connection was created.",
        endpointNotConfigured: "The public MCP endpoint is using the application default. Set KNOWME_MCP_PUBLIC_URL and KNOWME_MCP_RESOURCE_URL to the deployed service before connecting a client.", serviceReviewTitle: "Available KNOWME services", serviceReviewHint: "Only tools registered by the MCP gateway are listed. Review project and service permissions on the KNOWME authorization screen before approving.", readAccess: "Read only", writeAccess: "Write · approval may be required", wizardCompleteHint: "Finish setup in the external client. Connected status appears only after OAuth and a successful authenticated MCP tool call.", wizardSelectProvider: "Choose a provider first.", wizardInternalFocus: "Create your internal agent below.", wizardNoExternalInstall: "KNOWME cannot install or enable an app in your external account. Complete setup in that client."
    },
    hy: {
        wizardKicker: "KNOWME STUDIO · ԱՆՎՏԱՆԳ ԻՆՏԵԳՐՈՒՄ", wizardTitle: "Ավելացնել գործակալ", wizardChoose: "Ստեղծեք KNOWME-ի ներքին գործակալ կամ միացրեք արտաքին MCP հաճախորդ։", closeWizard: "Փակել",
        wizardStepType: "Տեսակ", wizardStepProvider: "Մատակարար", wizardStepSetup: "Կարգավորում", wizardStepReview: "Ստուգում", internalChoice: "KNOWME ներքին գործակալ", internalChoiceHint: "Աշխատում է Start Project-ում՝ OpenRouter մոդելով և ձեր սահմանած իրավունքներով։", externalChoice: "Միացնել արտաքին գործակալ", externalChoiceHint: "Կարգավորեք MCP հաճախորդը իր հավելվածում, ապա թույլատրեք մեկ KNOWME նախագիծ։", providerPrompt: "Ընտրեք արտաքին հաճախորդը", setupSummary: "Հաճախորդը միանում է KNOWME-ին հանրային MCP սերվերի միջոցով։",
        transportLabel: "Փոխանցում", transportValue: "Streamable HTTP", authLabel: "Նույնականացում", authValue: "OAuth 2.1 Authorization Code՝ PKCE-ով", protocolLabel: "Արձանագրություն", protocolValue: "Ընթացիկ SDK և աջակցվող հին հաճախորդներ",
        chatgptWizard: "ChatGPT վեբում բացեք Plugins-ը, ընտրեք + → Add custom MCP server, մուտքագրեք այս հանրային HTTPS հասցեն, կարգավորեք OAuth-ը, վերանայեք ռիսկի ծանուցումն ու հայտնաբերված գործիքները, ստեղծեք որպես plugin, տեղադրեք այն և նոր զրույցում գործարկեք KNOWME-ը։ Business-ում ստեղծումն ու հրապարակումը կատարում են ադմինիստրատորները/սեփականատերերը։ Enterprise/Edu-ում ադմինները RBAC-ով են որոշում՝ ով կարող է ստեղծել, և միայն ադմինները/սեփականատերերն են հրապարակում։ Pro-ն աջակցում է միայն ընթերցման/ստացման գործողություններին։ Անհատական MCP-ն հասանելի է միայն վեբում։",
        claudeWizard: "Claude web-ը, Cowork-ը և Desktop-ը աջակցում են հեռակա MCP միակցիչներ։ Ավելացրեք Customize → Connectors → Add custom connector բաժնից և ավարտեք OAuth-ը։ Սերվերը պետք է Anthropic-ի ամպից հասանելի լինի հանրային HTTPS 443 պորտով։ Team/Enterprise owner-ին կարող է անհրաժեշտ լինել միակցիչն ավելացնել workspace-ի համար։ Claude Code-ում՝ claude mcp add --transport http knowme ENDPOINT, ապա ստուգեք /mcp-ով։",
        cursorWizard: "Grok Build-ում բացեք Customize > MCPs բաժինը և ավելացրեք KNOWME-ը որպես հեռակա MCP սերվեր։ Այլընտրանքով՝ ստորևի JSON գրառումը միավորեք ձեր գործող mcp.json ֆայլի հետ։ Պահպանեք առկա գրառումները, պահեք ֆայլը և վերագործարկեք Grok Build-ը, եթե խմբագրել եք mcp.json-ը։ Անհրաժեշտության դեպքում ավարտեք OAuth մուտքը։ Այս ուղեցույցը վերաբերում է desktop Agents Window-ին․ Grok Build Terminal UI-ն օգտագործում է առանձին config.toml կամ grok mcp add հրամանը։",
        codexWizard: "Codex CLI-ում կամ դրա IDE ընդլայնման մեջ գործարկեք `codex mcp add knowme --url ENDPOINT`, փոխարինեք ENDPOINT-ը այս հասցեով, ապա ստուգեք `codex mcp list` հրամանով և ավարտեք OAuth-ը, եթե պահանջվի։ Կառավարվող Codex միջավայրերում քայլերը կարող են տարբերվել, ուստի օգտագործեք միայն հեռակա MCP և OAuth հստակ աջակցող միջավայր։",
        otherWizard: "Կարգավորեք Streamable HTTP և OAuth Authorization Code՝ PKCE-ով։ Մի պահեք bearer token-ը նախագծի ֆայլում։ OAuth-ից հետո ընտրեք մեկ KNOWME նախագիծ, ստուգեք իրավունքները, հայտնաբերեք գործիքները և փորձարկեք get_project-ը։",
        openOfficialGuide: "Բացել պաշտոնական ուղեցույցը", serverCheckIdle: "Սերվերի հասանելիությունը դեռ չի ստուգվել։", serverChecking: "Ստուգվում է կարգավորված սերվերը…", serverAvailable: "MCP health հասցեն պատասխանեց։ Սա հաստատում է միայն հասանելիությունը, ոչ թե հաճախորդի թույլտվությունը կամ կապը։", serverUnavailable: "MCP ստուգումը ձախողվեց։ Ստուգեք հանրային ծառայությունը, HTTPS-ը և KNOWME_MCP_ALLOWED_ORIGINS-ը. կապ չի ստեղծվել։",
        endpointNotConfigured: "Հանրային MCP հասցեն հավելվածի լռելյայնն է։ Մինչ միացնելը կարգավորեք KNOWME_MCP_PUBLIC_URL և KNOWME_MCP_RESOURCE_URL-ը։", serviceReviewTitle: "Հասանելի KNOWME ծառայություններ", serviceReviewHint: "Ցուցադրված են միայն MCP gateway-ում գրանցված գործիքները։ Թույլտվությունից առաջ վերանայեք նախագիծն ու ծառայությունները KNOWME-ի հաստատման էջում։", readAccess: "Միայն ընթերցում", writeAccess: "Գրում · կարող է պահանջվել հաստատում", wizardCompleteHint: "Ավարտեք կարգավորումը արտաքին հաճախորդում։ «Միացված» կերևա միայն OAuth-ից և հաջող նույնականացված MCP կանչից հետո։", wizardSelectProvider: "Սկզբում ընտրեք մատակարար։", wizardInternalFocus: "Ստեղծեք ներքին գործակալը ստորև։", wizardNoExternalInstall: "KNOWME-ը չի կարող տեղադրել կամ միացնել հավելվածը ձեր արտաքին հաշվում։ Ավարտեք կարգավորումը այնտեղ։"
    },
    ru: {
        wizardKicker: "KNOWME STUDIO · ЗАЩИЩЁННАЯ ИНТЕГРАЦИЯ", wizardTitle: "Добавить агента", wizardChoose: "Создайте внутреннего агента KNOWME или подключите внешний MCP-клиент.", closeWizard: "Закрыть",
        wizardStepType: "Тип", wizardStepProvider: "Провайдер", wizardStepSetup: "Настройка", wizardStepReview: "Проверка", internalChoice: "Внутренний агент KNOWME", internalChoiceHint: "Работает в Start Project с моделью OpenRouter и заданными вами разрешениями.", externalChoice: "Подключить внешнего агента", externalChoiceHint: "Настройте MCP-клиент в его приложении, затем разрешите доступ к конкретному проекту KNOWME.", providerPrompt: "Выберите внешний клиент", setupSummary: "Клиент подключается к KNOWME через публичный MCP-сервер.",
        transportLabel: "Транспорт", transportValue: "Streamable HTTP", authLabel: "Аутентификация", authValue: "OAuth 2.1 Authorization Code с PKCE", protocolLabel: "Протокол", protocolValue: "Текущая версия SDK и поддерживаемые старые клиенты",
        chatgptWizard: "В веб-версии ChatGPT откройте Plugins, выберите + → Add custom MCP server, укажите этот публичный HTTPS-адрес, настройте OAuth, проверьте предупреждение о рисках и обнаруженные инструменты, создайте plugin, установите его и вызовите KNOWME в новом чате. В Business создавать и публиковать могут администраторы/владельцы. В Enterprise/Edu администраторы через RBAC определяют, кто может создавать подключения; публиковать могут только администраторы/владельцы. Pro поддерживает только чтение/получение. Пользовательский MCP доступен только в веб-версии.",
        claudeWizard: "Claude web, Cowork и Desktop поддерживают удалённые MCP-коннекторы. Добавьте его через Customize → Connectors → Add custom connector и завершите OAuth. Сервер должен быть доступен из облака Anthropic по публичному HTTPS на порту 443. Владельцу Team/Enterprise может потребоваться добавить коннектор для workspace. Для Claude Code: claude mcp add --transport http knowme ENDPOINT, затем проверьте командой /mcp.",
        cursorWizard: "В Grok Build откройте Customize > MCPs и добавьте KNOWME как удалённый MCP-сервер. Либо объедините приведённую ниже JSON-запись с существующим файлом mcp.json. Сохраните текущие записи, сохраните файл и перезапустите Grok Build, если редактировали mcp.json. При запросе завершите OAuth. Эта инструкция относится к desktop Agents Window; Grok Build Terminal UI использует отдельный config.toml или команду grok mcp add.",
        codexWizard: "В Codex CLI или его IDE-расширении выполните `codex mcp add knowme --url ENDPOINT`, замените ENDPOINT этим адресом, затем проверьте настройку командой `codex mcp list` и завершите OAuth, если появится запрос. В управляемых средах Codex способ настройки может отличаться; используйте клиент с явной поддержкой удалённого MCP и OAuth.",
        otherWizard: "Настройте Streamable HTTP и OAuth Authorization Code с PKCE. Не помещайте bearer-токен в файл проекта. После OAuth выберите один проект KNOWME, проверьте разрешения, найдите инструменты и протестируйте get_project.",
        openOfficialGuide: "Открыть официальную инструкцию", serverCheckIdle: "Доступность сервера ещё не проверена.", serverChecking: "Проверяем настроенный сервер…", serverAvailable: "Ответил MCP health endpoint. Это подтверждает доступность, но не разрешение клиента или активное соединение.", serverUnavailable: "Проверка MCP не прошла. Проверьте публичный сервис, HTTPS и KNOWME_MCP_ALLOWED_ORIGINS; соединение не создано.",
        endpointNotConfigured: "Используется стандартный адрес MCP. Перед подключением задайте KNOWME_MCP_PUBLIC_URL и KNOWME_MCP_RESOURCE_URL для опубликованного сервиса.", serviceReviewTitle: "Доступные сервисы KNOWME", serviceReviewHint: "Показаны только инструменты текущего MCP gateway. Перед подтверждением проверьте проект и разрешения на экране KNOWME.", readAccess: "Только чтение", writeAccess: "Запись · может потребоваться подтверждение", wizardCompleteHint: "Завершите настройку во внешнем клиенте. Статус «Подключено» появится только после OAuth и успешного аутентифицированного вызова MCP-инструмента.", wizardSelectProvider: "Сначала выберите провайдера.", wizardInternalFocus: "Создайте внутреннего агента ниже.", wizardNoExternalInstall: "KNOWME не может установить или включить приложение во внешней учётной записи. Завершите настройку в клиенте."
    }
};
Object.assign(agentWizardTranslations.en, { openGrokBuildGuide: "Open Grok Build MCP guide" });
Object.assign(agentWizardTranslations.hy, { openGrokBuildGuide: "Բացել Grok Build MCP ուղեցույցը" });
Object.assign(agentWizardTranslations.ru, { openGrokBuildGuide: "Открыть руководство Grok Build MCP" });
for (const language of ["en", "hy", "ru"]) {
    const agentManager = translations[language].aiConnections.agentManager;
    Object.assign(agentManager, agentWizardTranslations[language]);
    agentManager.chatgptSteps = agentWizardTranslations[language].chatgptWizard;
    agentManager.claudeSteps = agentWizardTranslations[language].claudeWizard;
    agentManager.cursorSteps = agentWizardTranslations[language].cursorWizard;
    agentManager.codexSteps = agentWizardTranslations[language].codexWizard;
    agentManager.otherSteps = agentWizardTranslations[language].otherWizard;
}
Object.assign(translations.en.aiConnections, { oauthClientIdentity: "The client name is supplied through external OAuth metadata and may not prove the provider's brand identity. Confirm that you started authorization from the intended app." });
Object.assign(translations.hy.aiConnections, { oauthClientIdentity: "Արտաքին OAuth մետատվյալներում նշված հաճախորդի անունը պարտադիր չէ, որ հաստատի ապրանքանիշը։ Համոզվեք, որ թույլտվությունը սկսել եք ճիշտ հավելվածից։" });
Object.assign(translations.ru.aiConnections, { oauthClientIdentity: "Имя клиента из внешних метаданных OAuth само по себе не подтверждает бренд. Убедитесь, что авторизацию вы начали в нужном приложении." });
Object.assign(translations.en.aiConnections.agentManager, { internalLoginRequired: "Sign in with your verified KNOWME Agent account email to create an internal agent." });
Object.assign(translations.hy.aiConnections.agentManager, { internalLoginRequired: "Ներքին գործակալ ստեղծելու համար մուտք գործեք ձեր հաստատված KNOWME Agent հաշվի էլ․ փոստով։" });
Object.assign(translations.ru.aiConnections.agentManager, { internalLoginRequired: "Войдите с подтверждённой почтой аккаунта Agent KNOWME, чтобы создать внутреннего агента." });
Object.assign(translations.en.aiConnections.agentManager, { managePermissions: "Manage permissions", clientPermissions: "Client permissions", externalClientLabel: "Client-reported name:", permissionRevokeHint: "Uncheck a permission to remove it from this client immediately. To add permissions, reconnect and authorize them again.", reauthorizeToManage: "This grant has no active scope token. Reconnect in the external client before editing permissions.", savePermissions: "Save permissions" });
Object.assign(translations.hy.aiConnections.agentManager, { managePermissions: "Կառավարել թույլտվությունները", clientPermissions: "Հաճախորդի թույլտվություններ", externalClientLabel: "Հաճախորդի փոխանցած անունը․", permissionRevokeHint: "Անջատեք նշումը՝ այս հաճախորդից թույլտվությունն անմիջապես հանելու համար։ Նոր թույլտվություններ ավելացնելու համար կրկին միացեք և հաստատեք դրանք։", reauthorizeToManage: "Այս թույլտվության համար ակտիվ token չկա։ Թույլտվությունները փոխելուց առաջ կրկին միացեք արտաքին հաճախորդից։", savePermissions: "Պահպանել թույլտվությունները" });
Object.assign(translations.ru.aiConnections.agentManager, { managePermissions: "Управление разрешениями", clientPermissions: "Разрешения клиента", externalClientLabel: "Имя, указанное клиентом:", permissionRevokeHint: "Снимите отметку, чтобы немедленно отозвать разрешение у этого клиента. Чтобы добавить разрешения, подключитесь повторно и подтвердите их.", reauthorizeToManage: "Для этого разрешения нет активного токена. Подключитесь повторно из внешнего клиента, прежде чем менять права.", savePermissions: "Сохранить разрешения" });
Object.assign(translations.en.aiConnections, { flashPermissionsUpdated: "Connection permissions were reduced. Reauthorize in the external client to add permissions." });
Object.assign(translations.hy.aiConnections, { flashPermissionsUpdated: "Թույլտվությունները սահմանափակվել են։ Նոր թույլտվություններ ավելացնելու համար կրկին հաստատեք արտաքին հաճախորդում։" });
Object.assign(translations.ru.aiConnections, { flashPermissionsUpdated: "Разрешения подключения ограничены. Чтобы добавить права, повторно авторизуйте внешний клиент." });

let activeSiteLanguage = "en";

/* =========================================================
   GET TRANSLATION
========================================================= */

function getTranslation(language, key) {

    const parts =
        key.split(".");

    let value =
        translations[language];


    for (const part of parts) {

        if (!value) {
            return null;
        }

        value =
            value[part];
    }


    return value;
}


/* =========================================================
   CHANGE LANGUAGE
========================================================= */

function changeLanguage(language) {

    if (!translations[language]) {
        language = "en";
    }


    document
        .querySelectorAll("[data-i18n]")
        .forEach(element => {

            const key =
                element.dataset.i18n;


            const translation =
                getTranslation(
                    language,
                    key
                );


            if (typeof translation === "string") {
                const params = (() => {
                    try { return JSON.parse(element.dataset.i18nParams || "{}"); }
                    catch { return {}; }
                })();
                element.textContent = translation.replace(/\{([a-zA-Z0-9_]+)\}/g, (placeholder, name) => {
                    return Object.prototype.hasOwnProperty.call(params, name) ? String(params[name]) : placeholder;
                });
            }

        });

    document
        .querySelectorAll("[data-i18n-content]")
        .forEach(element => {
            const translation = getTranslation(language, element.dataset.i18nContent);
            if (typeof translation === "string") {
                element.setAttribute("content", translation);
            }
        });

    document.querySelectorAll("[data-i18n-aria-label]").forEach(element => {
        const translation = getTranslation(language, element.dataset.i18nAriaLabel);
        if (typeof translation === "string") element.setAttribute("aria-label", translation);
    });


    /* HTML LANGUAGE */
        /* CHAT PLACEHOLDER TRANSLATION */

    document
        .querySelectorAll("[data-i18n-placeholder]")
        .forEach(element => {

            const key = element.dataset.i18nPlaceholder;

            const translation = getTranslation(language, key);

            if (typeof translation === "string") {
                element.setAttribute("placeholder", translation);
            }
        });

    const validationMessage = (input) => {
        const key = input.dataset.aiValidation;
        if (!key) return;
        input.setCustomValidity("");
        const messageKey = input.validity.valueMissing
            ? `aiConnections.validation.${key}Required`
            : input.validity.typeMismatch
                ? `aiConnections.validation.${key}Invalid`
                : "";
        const message = messageKey ? getTranslation(language, messageKey) : "";
        if (typeof message === "string") input.setCustomValidity(message);
    };

    document.querySelectorAll("[data-ai-validation]").forEach(input => {
        if (input._aiValidationHandler) {
            input.removeEventListener("invalid", input._aiValidationHandler);
            input.removeEventListener("input", input._aiValidationHandler);
            input.removeEventListener("change", input._aiValidationHandler);
        }
        input._aiValidationHandler = () => validationMessage(input);
        input.addEventListener("invalid", input._aiValidationHandler);
        input.addEventListener("input", input._aiValidationHandler);
        input.addEventListener("change", input._aiValidationHandler);
        validationMessage(input);
    });

    document.querySelectorAll("[data-language-field]").forEach(input => {
        input.value = language;
    });


    /* CHAT SEND BUTTON TRANSLATION */

    const chatSendButton = document.getElementById("knowmeChatSend");

    const chatSendLabel = getTranslation(language, "chat.send");

    if (chatSendButton && typeof chatSendLabel === "string") {
        chatSendButton.setAttribute("aria-label", chatSendLabel);
    }

    document.documentElement.lang =
        language;


    /* ACTIVE LANGUAGE BUTTON */

    document
        .querySelectorAll(".lang-btn")
        .forEach(button => {

            button.classList.toggle(
                "active",
                button.dataset.lang === language
            );

        });


    /* SAVE LANGUAGE */

    localStorage.setItem(
        "knowme-language",
        language
    );

    activeSiteLanguage = language;
}


/* =========================================================
   LANGUAGE BUTTON EVENTS
========================================================= */

document
    .querySelectorAll(".lang-btn")
    .forEach(button => {

        button.addEventListener(
            "click",
            () => {

                changeLanguage(
                    button.dataset.lang
                );

            }
        );

    });


/* =========================================================
   LOAD SAVED LANGUAGE
========================================================= */

const savedLanguage =
    localStorage.getItem("knowme-language")
    || "en";


changeLanguage(savedLanguage);
document.querySelectorAll(".admin-delete-form").forEach((form) => {

    form.addEventListener("submit", (event) => {

        const confirmed = confirm(
            "Delete this message permanently?"
        );

        if (!confirmed) {
            event.preventDefault();
        }

    });

});


/* =========================================================
   KNOWME STUDIO V2
   WHY KNOWME — CINEMATIC EXPERIENCE
   Clean single implementation
========================================================= */

(function () {
    "use strict";

    function attachKnowmeVideoSoundToggle(video, mount, extraClass = "") {
        if (!video || !mount || video.dataset.knSoundToggleReady === "true") return null;

        const button = document.createElement("button");
        button.type = "button";
        button.className = `km-video-sound-toggle${extraClass ? ` ${extraClass}` : ""}`;
        button.setAttribute("aria-pressed", "false");
        button.setAttribute("aria-label", "Turn video sound on");
        button.title = "Turn video sound on";
        button.innerHTML = `
            <svg class="km-video-sound-icon km-video-sound-icon--muted" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5Z"></path>
                <path d="m17 9 5 6m0-6-5 6"></path>
            </svg>
            <svg class="km-video-sound-icon km-video-sound-icon--on" viewBox="0 0 24 24" width="19" height="19" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M11 5 6 9H3v6h3l5 4V5Z"></path>
                <path d="M15.5 8.5a5 5 0 0 1 0 7"></path>
                <path d="M18.5 5.5a9 9 0 0 1 0 13"></path>
            </svg>
            <span class="km-video-sound-sr">Video sound</span>
        `;

        const syncButton = () => {
            const enabled = !video.muted;
            button.setAttribute("aria-pressed", String(enabled));
            button.setAttribute("aria-label", enabled ? "Turn video sound off" : "Turn video sound on");
            button.title = enabled ? "Turn video sound off" : "Turn video sound on";
            button.dataset.soundEnabled = String(enabled);
        };

        button.addEventListener("click", () => {
            if (video.dataset.knPlaybackDisabled === "true") return;

            // The homepage hero has a dedicated lifecycle controller. Route
            // sound changes through it instead of calling load()/play() here;
            // two independent controllers caused play/pause AbortError races.
            if (video.matches(".km-hero-video")) {
                const controller = video.__knowmeHeroVideoController;
                if (typeof controller?.toggleSound === "function") {
                    controller.toggleSound();
                } else {
                    const enableSound = video.muted;
                    video.defaultMuted = !enableSound;
                    video.muted = !enableSound;
                    if (enableSound) {
                        video.removeAttribute("muted");
                        if (video.volume === 0) video.volume = 1;
                    } else {
                        video.setAttribute("muted", "");
                    }
                }
                syncButton();
                return;
            }

            const enableSound = video.muted;
            if (enableSound) {
                // A visitor may enable sound before the lazy loader has restored
                // the deferred source (for example, with data-saving enabled).
                let sourceChanged = false;
                if (!video.getAttribute("src") && video.dataset.src) {
                    video.setAttribute("src", video.dataset.src);
                    sourceChanged = true;
                }
                video.querySelectorAll("source[data-src]").forEach((source) => {
                    if (!source.getAttribute("src")) {
                        source.setAttribute("src", source.dataset.src);
                        sourceChanged = true;
                    }
                });
                if (sourceChanged || video.networkState === HTMLMediaElement.NETWORK_EMPTY) {
                    video.load();
                }

                // This runs directly inside the user's click gesture, allowing
                // browsers to unmute an already-playing background video.
                video.defaultMuted = false;
                video.removeAttribute("muted");
                video.muted = false;
                if (video.volume === 0) video.volume = 1;
                syncButton();

                let playback;
                if (video.paused && video.dataset.knHeroPlayPending !== "true") {
                    try {
                        playback = video.play();
                    } catch (error) {
                        video.muted = true;
                        video.defaultMuted = true;
                        video.setAttribute("muted", "");
                        syncButton();
                        console.warn("[KNOWME] Video audio playback could not start.", error);
                        return;
                    }
                }
                if (playback && typeof playback.catch === "function") {
                    playback.catch((error) => {
                        video.muted = true;
                        video.defaultMuted = true;
                        video.setAttribute("muted", "");
                        syncButton();
                        if (error?.name !== "NotAllowedError") {
                            console.warn("[KNOWME] Video audio playback could not start.", error);
                        }
                    });
                }
            } else {
                video.muted = true;
                video.defaultMuted = true;
                video.setAttribute("muted", "");
                syncButton();
            }
        });

        video.addEventListener("volumechange", syncButton);
        video.dataset.knSoundToggleReady = "true";
        mount.appendChild(button);
        syncButton();
        return button;
    }

    function initDeferredPageVideos() {
        const lazyVideos = Array.from(document.querySelectorAll("video[data-kn-lazy-video]"));
        document.querySelectorAll("video[data-kn-audio-toggle]").forEach((video) => {
            const mount = video.closest(".km-hero") || video.parentElement;
            attachKnowmeVideoSoundToggle(video, mount);
        });

        // Homepage hero playback is owned by homepage_motion.js. Keeping it out
        // of this generic controller prevents independent play/pause/visibility
        // handlers from racing on the same media element.
        const videos = lazyVideos.filter((video) => !video.matches(".km-hero-video"));
        if (!videos.length) return;

        const inView = new WeakMap();
        const loaded = new WeakSet();
        let observer = null;
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        const dataSaver = knowmeNavigator.connection?.saveData === true;
        const mediaAllowed = !reducedMotion && !dataSaver;

        const restoreSources = (video) => {
            let changed = false;
            const directSource = video.dataset.src;
            if (!video.getAttribute("src") && directSource) {
                video.setAttribute("src", directSource);
                changed = true;
            }
            video.querySelectorAll("source[data-src]").forEach((source) => {
                if (!source.getAttribute("src")) {
                    source.setAttribute("src", source.dataset.src);
                    changed = true;
                }
            });
            if (!loaded.has(video)) {
                video.preload = "metadata";
                if (changed || video.networkState === HTMLMediaElement.NETWORK_EMPTY) {
                    video.load();
                }
                loaded.add(video);
            }
        };

        const syncPlayback = (video) => {
            const visible = Boolean(inView.get(video));
            if (!mediaAllowed || document.hidden || !visible) {
                if (!video.paused) video.pause();
                return;
            }
            restoreSources(video);
            if (video.hasAttribute("autoplay") || video.autoplay) {
                let playback;
                try {
                    playback = video.play();
                } catch (error) {
                    console.warn("[KNOWME] Deferred background video could not play.", error);
                    return;
                }
                if (playback && typeof playback.catch === "function") {
                    playback.catch((error) => {
                        // The page keeps its CSS/background fallback if autoplay is blocked.
                        if (error?.name !== "NotAllowedError") {
                            console.warn("[KNOWME] Deferred background video could not play.", error);
                        }
                    });
                }
            }
        };

        videos.forEach((video) => {
            video.muted = true;
            video.defaultMuted = true;
            video.playsInline = true;
            video.preload = "none";
            const bounds = video.getBoundingClientRect();
            inView.set(video, bounds.bottom >= -100 && bounds.top <= window.innerHeight + 100);
            if (!mediaAllowed) video.pause();
        });

        if ("IntersectionObserver" in window) {
            observer = new IntersectionObserver((entries) => {
                entries.forEach((entry) => {
                    inView.set(entry.target, entry.isIntersecting);
                    syncPlayback(entry.target);
                });
            }, { threshold: 0.01, rootMargin: "180px 0px" });
            videos.forEach((video) => observer.observe(video));
        } else {
            videos.forEach((video) => {
                inView.set(video, true);
                syncPlayback(video);
            });
        }

        document.addEventListener("visibilitychange", () => {
            videos.forEach(syncPlayback);
        });
        window.addEventListener("pagehide", () => {
            videos.forEach((video) => video.pause());
            observer?.disconnect();
        }, { once: true });
    }

    initDeferredPageVideos();

    function initWhyKnowmeIntro() {
        const page = document.querySelector(".why-page");
        const intro = document.getElementById("whyIntro");
        const video = document.getElementById("whyIntroVideo");
        const content = document.getElementById("whyContent");

        if (!page || !intro || !video || !content) {
            return;
        }

        const brandLetters = page.querySelectorAll(".why-brand-letter");
        const brandStudio = page.querySelector(".why-brand-studio");
        const taglineWords = page.querySelectorAll(".why-tagline-word");

        document.body.classList.add("why-intro-active");
        page.classList.add("intro-running");

        video.muted = true;
        video.defaultMuted = true;
        video.autoplay = true;
        video.playsInline = true;
        video.loop = false;
        video.controls = false;

        // The intro remains muted for autoplay. Sound is enabled only after an
        // explicit user gesture; the fixed control remains available after the
        // cinematic intro transitions into its background loop.
        attachKnowmeVideoSoundToggle(video, document.body, "km-video-sound-toggle--fixed");

        let finished = false;
        let brandShown = false;
        let taglineShown = false;
        let finishTimer = null;

        // The source is stored in data-src so the browser does not fetch the full
        // intro video before this page's controller is ready.
        video.querySelectorAll("source[data-src]").forEach((source) => {
            if (!source.getAttribute("src")) source.setAttribute("src", source.dataset.src);
        });
        video.preload = "metadata";
        if (video.networkState === HTMLMediaElement.NETWORK_EMPTY) video.load();

        function playVideo() {
            const result = video.play();

            if (result && typeof result.catch === "function") {
                result.catch(() => {
                    // Muted autoplay can still be blocked by a browser.
                    // Retry when enough data is available or page becomes visible.
                });
            }
        }

        function revealBrand() {
            if (brandShown || finished) return;
            brandShown = true;

            page.classList.add("intro-brand-visible");

            brandLetters.forEach((letter, index) => {
                window.setTimeout(() => {
                    letter.classList.add("assembled");
                }, index * 105);
            });

            if (brandStudio) {
                window.setTimeout(() => {
                    brandStudio.classList.add("assembled");
                }, brandLetters.length * 105 + 180);
            }
        }

        function revealTagline() {
            if (taglineShown || finished) return;
            taglineShown = true;

            page.classList.add("intro-tagline-visible");

            taglineWords.forEach((word, index) => {
                window.setTimeout(() => {
                    word.classList.add("assembled");
                }, index * 160);
            });
        }

        function finishIntro() {
            if (finished) return;
            finished = true;

            window.clearTimeout(finishTimer);

            page.classList.remove("intro-running");
            page.classList.add("intro-finished");

            document.body.classList.remove("why-intro-active");

            // Never allow the page to remain visually empty.
            content.style.opacity = "1";
            content.style.visibility = "visible";
            content.style.transform = "translateY(0)";

            // Keep the same film gently alive in the background.
            video.loop = true;
            playVideo();
        }

        function getDuration() {
            return Number.isFinite(video.duration) && video.duration > 0
                ? video.duration
                : 30;
        }

        function setupTimeline() {
            const duration = getDuration();
            const ms = duration * 1000;

            // Cinematic timing: video starts immediately, then the red KNOWME letters assemble.
            // The tagline follows, and only then does the page reveal the full Why KNOWME content.
            const brandAt = Math.max(2_400, Math.min(ms * 0.18, ms - 8_500));
            const taglineAt = Math.max(4_600, Math.min(ms * 0.34, ms - 5_500));
            const finishAt = Math.max(8_500, Math.min(ms * 0.46, ms - 900));

            window.setTimeout(revealBrand, brandAt);
            window.setTimeout(revealTagline, taglineAt);

            finishTimer = window.setTimeout(finishIntro, finishAt);
        }

        function progressFallback() {
            if (finished || !video.duration) return;

            const progress = video.currentTime / video.duration;

            if (progress >= 0.42) revealBrand();
            if (progress >= 0.63) revealTagline();
            if (progress >= 0.88) finishIntro();
        }

        // Start the film immediately on first load.
        playVideo();

        video.addEventListener("loadeddata", playVideo, { once: true });
        video.addEventListener("canplay", playVideo);
        video.addEventListener("timeupdate", progressFallback);
        video.addEventListener("ended", finishIntro);

        if (video.readyState >= 1) {
            setupTimeline();
        } else {
            video.addEventListener("loadedmetadata", setupTimeline, { once: true });
        }

        // Hard fallback: even if metadata/timers fail, the page still transitions.
        window.setTimeout(() => {
            if (!finished) {
                revealBrand();
                window.setTimeout(revealTagline, 700);
                window.setTimeout(finishIntro, 1_600);
            }
        }, 15_000);

        window.addEventListener("pageshow", () => {
            if (!finished || video.paused) {
                playVideo();
            }
        });

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && video.paused) {
                playVideo();
            }
        });
    }

    document.addEventListener("DOMContentLoaded", initWhyKnowmeIntro);
})();
/* =========================================================
   KNOWME AI CHAT
   Homepage only
========================================================= */

(function initKnowmeChat() {

    "use strict";

    const chatForm = document.getElementById("knowmeChatForm");
    const messagesContainer = document.getElementById("knowmeChatMessages");
    const chatInput = document.getElementById("knowmeChatInput");
    const sendButton = document.getElementById("knowmeChatSend");
    const chatStatus = document.getElementById("knowmeChatStatus");
    const chatDock = document.getElementById("knowmeChatDock");
const chatPanel = document.getElementById("knowmeChatPanel");
const chatToggle = document.getElementById("knowmeChatToggle");
const chatClose = document.getElementById("knowmeChatClose");
const chatTurnstile = document.getElementById("knowmeChatTurnstile");
    // This script runs only when the homepage chat exists.
    if (
    !chatForm ||
    !messagesContainer ||
    !chatInput ||
    !sendButton ||
    !chatStatus ||
    !chatDock ||
    !chatPanel ||
    !chatToggle ||
    !chatClose
) {
        return;
    }/* =====================================================
   CHAT STATE AND SECURITY
===================================================== */

const csrfToken = document
    .querySelector('meta[name="csrf-token"]')
    ?.getAttribute("content") || "";

const conversation = [];

let isSending = false;
    /* =====================================================
   FLOATING CHAT OPEN / CLOSE
===================================================== */

let isPinnedOpen = false;
let hoverCloseTimer = null;

const supportsHover = window.matchMedia(
    "(hover: hover) and (pointer: fine)"
).matches;


// Keep the floating chat inside the actually visible mobile viewport.
// On phones, the virtual keyboard can reduce the Visual Viewport
// without changing the document's layout viewport.
function updateKnowmeChatViewport() {

    const visualViewport = window.visualViewport;
    const viewportHeight = visualViewport
        ? visualViewport.height
        : window.innerHeight;

    const visibleBottom = visualViewport
        ? visualViewport.height + visualViewport.offsetTop
        : window.innerHeight;

    const keyboardInset = Math.max(
        0,
        window.innerHeight - visibleBottom
    );

    document.documentElement.style.setProperty(
        "--knowme-chat-viewport-height",
        `${Math.round(viewportHeight)}px`
    );

    document.documentElement.style.setProperty(
        "--knowme-chat-keyboard-inset",
        `${Math.round(keyboardInset)}px`
    );
}

updateKnowmeChatViewport();
window.addEventListener("resize", updateKnowmeChatViewport, { passive: true });

if (window.visualViewport) {
    window.visualViewport.addEventListener(
        "resize",
        updateKnowmeChatViewport,
        { passive: true }
    );
    window.visualViewport.addEventListener(
        "scroll",
        updateKnowmeChatViewport,
        { passive: true }
    );
}


function setChatPanelOpen(isOpen) {

    chatDock.classList.toggle("is-open", isOpen);

    chatToggle.setAttribute(
        "aria-expanded",
        String(isOpen)
    );

    chatPanel.setAttribute(
        "aria-hidden",
        String(!isOpen)
    );

}


function cancelHoverClose() {

    if (hoverCloseTimer !== null) {

        window.clearTimeout(hoverCloseTimer);
        hoverCloseTimer = null;

    }

}


function scheduleHoverClose() {

    if (!supportsHover || isPinnedOpen) {
        return;
    }

    cancelHoverClose();

    hoverCloseTimer = window.setTimeout(function () {

        const focusInside =
            chatDock.contains(document.activeElement);

        const pointerOverButton =
            chatToggle.matches(":hover");

        const pointerOverPanel =
            chatPanel.matches(":hover");

        if (
            !isPinnedOpen &&
            !focusInside &&
            !pointerOverButton &&
            !pointerOverPanel
        ) {
            setChatPanelOpen(false);
        }

    }, 350);

}


// Hover on launcher opens the chat.
if (supportsHover) {

    chatToggle.addEventListener("mouseenter", function () {

        cancelHoverClose();
        setChatPanelOpen(true);

    });

    chatToggle.addEventListener("mouseleave", scheduleHoverClose);


    // Keep it open while moving the mouse into the panel.
    chatPanel.addEventListener("mouseenter", function () {

        cancelHoverClose();
        setChatPanelOpen(true);

    });

    chatPanel.addEventListener("mouseleave", scheduleHoverClose);

}


// Click pins or unpins the chat.
chatToggle.addEventListener("click", function () {

    cancelHoverClose();

    if (isPinnedOpen) {

        isPinnedOpen = false;
        setChatPanelOpen(false);

    } else {

        isPinnedOpen = true;
        setChatPanelOpen(true);

        // Do not open the phone keyboard just because the chat panel opened.
        // On desktop, focus the input for immediate typing as before.
        if (supportsHover) {
            chatInput.focus({ preventScroll: true });
        }

    }

});


// Close button.
chatClose.addEventListener("click", function () {

    cancelHoverClose();

    isPinnedOpen = false;
    setChatPanelOpen(false);

    chatToggle.focus();

});


// Escape key.
document.addEventListener("keydown", function (event) {

    if (
        event.key === "Escape" &&
        chatDock.classList.contains("is-open")
    ) {

        cancelHoverClose();

        isPinnedOpen = false;
        setChatPanelOpen(false);

        chatToggle.focus();

    }

});


// Close when keyboard focus leaves the widget.
chatDock.addEventListener("focusout", function () {

    window.setTimeout(function () {

        if (
            !isPinnedOpen &&
            !chatDock.matches(":hover") &&
            !chatDock.contains(document.activeElement)
        ) {
            setChatPanelOpen(false);
        }

    }, 0);

});


    /* =====================================================
       TRANSLATIONS
    ===================================================== */

    function chatText(key) {

        const translation = getTranslation(
            activeSiteLanguage,
            key
        );

        if (typeof translation === "string") {
            return translation;
        }

        return getTranslation("en", key) || key;
    }


    /* =====================================================
       STATUS
    ===================================================== */

    function setChatStatus(message, type = "") {

        chatStatus.textContent = message;

        chatStatus.classList.remove(
            "is-error",
            "is-loading"
        );

        if (type) {
            chatStatus.classList.add(`is-${type}`);
        }
    }


    /* =====================================================
       SCROLL
    ===================================================== */

    function scrollChatToBottom() {

        messagesContainer.scrollTop =
            messagesContainer.scrollHeight;
    }


    /* =====================================================
       ADD MESSAGE
    ===================================================== */
/* =====================================================
   KNOWME AI — TYPEWRITER RESPONSE ANIMATION
===================================================== */

async function animateAssistantText(element, text) {

    const characters = Array.from(text);

    const textNode = document.createTextNode("");

    element.textContent = "";
    element.appendChild(textNode);

    element.classList.add("is-typing");

    // Adapt speed to response length.
    const speed = characters.length > 500
        ? 7
        : characters.length > 220
            ? 10
            : 15;

    for (let i = 0; i < characters.length; i++) {

        const character = characters[i];

        textNode.appendData(character);

        // Keep the latest answer visible.
        if (i % 4 === 0) {
            scrollChatToBottom();
        }

        let delay = speed;

        // Natural pauses after punctuation.
        if (".!?։".includes(character)) {
            delay += 100;
        } else if (",;:".includes(character)) {
            delay += 45;
        } else if (character === "\n") {
            delay += 70;
        }

        await new Promise(resolve => {
            window.setTimeout(resolve, delay);
        });

    }

    element.classList.remove("is-typing");

    scrollChatToBottom();
}
    function addChatMessage(role, content) {

        const message = document.createElement("div");

        message.className =
            "knowme-ai-message " +
            (role === "user"
                ? "user-message"
                : "assistant-message");


        const avatar = document.createElement("div");

        avatar.className = "knowme-ai-message-avatar";

        avatar.textContent =
            role === "user" ? "U" : "K";


        const messageContent = document.createElement("div");

        messageContent.className =
            "knowme-ai-message-content";


        const label = document.createElement("span");

        label.textContent =
            role === "user"
                ? chatText("chat.you")
                : chatText("chat.assistant");


        const paragraph = document.createElement("p");

        // Use textContent, never innerHTML, for user/provider text.
        // User messages appear immediately.
// Assistant messages use the typewriter animation.
if (role === "assistant") {

    void animateAssistantText(paragraph, content).catch(() => {
        paragraph.textContent = content;
        paragraph.classList.remove("is-typing");
        scrollChatToBottom();
    });

} else {

    paragraph.textContent = content;

}


        messageContent.appendChild(label);
        messageContent.appendChild(paragraph);

        message.appendChild(avatar);
        message.appendChild(messageContent);

        messagesContainer.appendChild(message);

        scrollChatToBottom();

        return message;
    }


    /* =====================================================
       TYPING INDICATOR
    ===================================================== */

    function addTypingIndicator() {

        const message = document.createElement("div");

        message.className =
            "knowme-ai-message assistant-message";


        const avatar = document.createElement("div");

        avatar.className = "knowme-ai-message-avatar";
        avatar.textContent = "K";


        const content = document.createElement("div");

        content.className = "knowme-ai-message-content";


        const label = document.createElement("span");

        label.textContent = chatText("chat.assistant");


        const typing = document.createElement("div");

        typing.className = "knowme-ai-typing";

        typing.setAttribute("aria-label", chatText("chat.thinking"));


        for (let i = 0; i < 3; i++) {

            const dot = document.createElement("span");

            typing.appendChild(dot);
        }


        content.appendChild(label);
        content.appendChild(typing);

        message.appendChild(avatar);
        message.appendChild(content);

        messagesContainer.appendChild(message);

        scrollChatToBottom();

        return message;
    }


    /* =====================================================
       SEND MESSAGE
    ===================================================== */

    async function sendChatMessage(messageText) {

        if (isSending) {
            return;
        }

        const message = messageText.trim();

        if (!message) {
            return;
        }

        if (!csrfToken) {

            setChatStatus(
                chatText("chat.securityError"),
                "error"
            );

            return;
        }

        const turnstileToken = chatTurnstile
            ? (window.getKnowmeTurnstileToken?.(chatTurnstile) || "")
            : "";

        if (chatTurnstile && !turnstileToken) {
            setChatStatus(
                chatText("chat.turnstileRequired"),
                "error"
            );
            return;
        }

        const shouldRestoreInputFocus =
            chatInput === document.activeElement;

        isSending = true;

        sendButton.disabled = true;
        chatInput.disabled = true;

        addChatMessage("user", message);

        conversation.push({
            role: "user",
            content: message
        });

        setChatStatus(
            chatText("chat.thinking"),
            "loading"
        );

        const typingIndicator = addTypingIndicator();


        try {

            const response = await fetch("/api/chat", {

                method: "POST",

                credentials: "same-origin",

                headers: {
                    "Content-Type": "application/json",
                    "X-CSRFToken": csrfToken
                },

                body: JSON.stringify({
                    messages: conversation.slice(-31),
                    turnstile_token: turnstileToken
                })

            });


            const responseText = await response.text();

let result = null;

try {
    result = responseText
        ? JSON.parse(responseText)
        : null;
} catch (parseError) {

    console.error(
        "[KNOWME AI] Non-JSON response:",
        {
            status: response.status,
            contentType: response.headers.get("content-type")
        }
    );
}


            if (!response.ok) {

    console.error(
        "[KNOWME AI] API HTTP error:",
        response.status
    );

    const apiError = new Error(
        result?.error || `HTTP ${response.status}`
    );
    apiError.code = result?.error_code;
    apiError.retryAfter = Number.isInteger(result?.retry_after)
        ? result.retry_after
        : null;
    throw apiError;
}

if (
    !result ||
    typeof result.reply !== "string" ||
    !result.reply.trim()
) {
    console.error(
        "[KNOWME AI] Invalid API response"
    );

    throw new Error("Invalid AI response");
}


            const reply = result.reply.trim();

            conversation.push({
                role: "assistant",
                content: reply
            });


            // Bound API history while leaving every rendered message in the chat.
            if (conversation.length > 30) {

                conversation.splice(
                    0,
                    conversation.length - 30
                );
            }


            typingIndicator.remove();

            addChatMessage("assistant", reply);

            setChatStatus(
                chatText("chat.hint")
            );


        } catch (error) {

            typingIndicator.remove();

            // Remove the failed user message from API history.
            const lastMessage =
                conversation[conversation.length - 1];

            if (lastMessage && lastMessage.role === "user") {
                conversation.pop();
            }

            console.error(
                "[KNOWME AI] Chat request failed:",
                error
            );

            let statusMessage = chatText("chat.error");

            if (error?.code === "AI_CONTEXT_TOO_LARGE") {
                statusMessage = chatText("chat.contextTooLarge");
            } else if ([
                "AI_REQUEST_TOO_LARGE",
                "AI_MESSAGE_TOO_LARGE",
                "AI_CONVERSATION_TOO_LARGE",
                "AI_TOO_MANY_MESSAGES"
            ].includes(error?.code)) {
                statusMessage = chatText("chat.requestTooLarge");
            } else if (error?.code === "AI_GLOBAL_DAILY_QUOTA_EXCEEDED") {
                statusMessage = chatText("chat.platformCapacity");
                if (error.retryAfter > 0) {
                    statusMessage += chatText("chat.retryAfter")
                        .replace("{minutes}", String(Math.ceil(error.retryAfter / 60)));
                }
            } else if (error?.code === "AI_VISITOR_CONCURRENCY_LIMITED") {
                statusMessage = chatText("chat.requestInProgress");
                if (error.retryAfter > 0 && error.retryAfter < 120) {
                    statusMessage += chatText("chat.retryAfterSeconds")
                        .replace("{seconds}", String(error.retryAfter));
                }
            } else if (error?.code === "AI_VISITOR_DAILY_QUOTA_EXCEEDED") {
                statusMessage = chatText("chat.dailyLimit");
                if (error.retryAfter > 0) {
                    statusMessage += chatText("chat.retryAfter")
                        .replace("{minutes}", String(Math.ceil(error.retryAfter / 60)));
                }
            } else if (error?.code === "AI_PROVIDER_RATE_LIMITED") {
                statusMessage = chatText("chat.providerRateLimited");
            } else if (error?.code === "AI_ACCOUNT_DAILY_QUOTA_EXCEEDED") {
                statusMessage = chatText("chat.accountAllowance");
                if (error.retryAfter > 0) {
                    statusMessage += chatText("chat.retryAfter")
                        .replace("{minutes}", String(Math.ceil(error.retryAfter / 60)));
                }
            } else if (error?.code === "AI_QUOTA_TEMPORARY_FAILURE") {
                statusMessage = chatText("chat.temporarilyBusy");
            } else if (String(error?.code || "").includes("QUOTA_EXCEEDED")) {
                statusMessage = chatText("chat.dailyLimit");
                if (error.retryAfter > 0) {
                    statusMessage += chatText("chat.retryAfter")
                        .replace("{minutes}", String(Math.ceil(error.retryAfter / 60)));
                }
            } else if (error?.code === "AI_RATE_LIMITED") {
                statusMessage = chatText("chat.rateLimited");
                if (error.retryAfter > 0 && error.retryAfter < 120) {
                    statusMessage += chatText("chat.retryAfterSeconds")
                        .replace("{seconds}", String(error.retryAfter));
                } else if (error.retryAfter >= 120) {
                    statusMessage += chatText("chat.retryAfter")
                        .replace("{minutes}", String(Math.ceil(error.retryAfter / 60)));
                }
            }

            setChatStatus(
                statusMessage,
                "error"
            );

        } finally {

            if (chatTurnstile) {
                window.resetKnowmeTurnstile?.(chatTurnstile);
            }

            isSending = false;

            sendButton.disabled = false;
            chatInput.disabled = false;

            if (shouldRestoreInputFocus) {
                chatInput.focus({ preventScroll: true });
            }

        }
    }


    /* =====================================================
       FORM SUBMISSION
    ===================================================== */

    chatForm.addEventListener("submit", function (event) {

        event.preventDefault();

        const message = chatInput.value.trim();

        if (!message || isSending) {
            return;
        }

        chatInput.value = "";
        chatInput.style.height = "auto";

        void sendChatMessage(message);

    });


    /* =====================================================
       TEXTAREA AUTO RESIZE
    ===================================================== */

    chatInput.addEventListener("input", function () {

        chatInput.style.height = "auto";

        chatInput.style.height =
            Math.min(chatInput.scrollHeight, 140) + "px";

    });


    /* =====================================================
       ENTER TO SEND
       SHIFT + ENTER = NEW LINE
    ===================================================== */

    chatInput.addEventListener("keydown", function (event) {

        if (
            event.key === "Enter" &&
            !event.shiftKey &&
            !event.isComposing
        ) {

            event.preventDefault();

            chatForm.requestSubmit();
        }

    });


    /* =====================================================
       INITIAL STATUS
    ===================================================== */

    setChatStatus(
        chatText("chat.hint")
    );

})();


/* =========================================================
   START PROJECT — MULTI-STEP WIZARD
========================================================= */

(function initStartProjectWizard() {
    "use strict";

    const form = document.getElementById("startProjectForm");
    if (!form) return;

    // Restore previously submitted choices after server-side validation errors.
    // Keeping Jinja expressions inside quoted data attributes also preserves valid HTML syntax in IDE inspections.
    form.querySelectorAll("[data-sp-initial-checked]").forEach((input) => {
        input.checked = input.dataset.spInitialChecked === "true";
        input.removeAttribute("data-sp-initial-checked");
    });

    const panels = Array.from(form.querySelectorAll("[data-step-panel]"));
    const indicators = Array.from(form.querySelectorAll("[data-step-indicator]"));
    const progressBar = document.getElementById("spProgressBar");
    const stepNumber = document.getElementById("spStepNumber");
    const currentTitle = document.getElementById("spCurrentTitle");
    const previousButton = document.getElementById("spPrevButton");
    const nextButton = document.getElementById("spNextButton");
    const submitButton = document.getElementById("spSubmitButton");
    const validationMessage = document.getElementById("spValidationMessage");
    const summaryContent = document.getElementById("spSummaryContent");
    const fallbackSubmit = form.querySelector(".sp-nojs-submit");

    if (!panels.length || !previousButton || !nextButton || !submitButton) return;

    const titleKeys = [
        "startProject.step1Title",
        "startProject.step2Title",
        "startProject.step3Title",
        "startProject.step4Title"
    ];
    const validationKeys = [
        "startProject.validationRequired",
        "startProject.validationRequired",
        "startProject.validationPages",
        "startProject.validationContact"
    ];

    let currentStep = 0;
    form.classList.add("sp-wizard-ready");
    if (fallbackSubmit) fallbackSubmit.hidden = true;

    function wizardText(key, fallback) {
        const language = document.documentElement.lang || "en";
        return getTranslation(language, key)
            || getTranslation("en", key)
            || fallback;
    }

    function setMessage(message) {
        validationMessage.textContent = message || "";
        validationMessage.classList.toggle("is-visible", Boolean(message));
    }

    function selectedValue(name) {
        const selected = form.querySelector(`input[name="${name}"]:checked`);
        return selected ? selected.value : "";
    }

    function validateStep(index) {
        setMessage("");

        if (index === 0) {
            if (!selectedValue("website_type") || !selectedValue("website_goal")) {
                setMessage(wizardText(validationKeys[index], "Complete the required selections."));
                return false;
            }
        }

        if (index === 1) {
            if (!selectedValue("design_style") || !selectedValue("pages_scope")) {
                setMessage(wizardText(validationKeys[index], "Complete the required selections."));
                return false;
            }
        }

        if (index === 2) {
            if (!form.querySelector('input[name="required_pages"]:checked')) {
                setMessage(wizardText("startProject.validationPages", "Choose at least one page or section."));
                return false;
            }
            if (!selectedValue("budget") || !selectedValue("deadline")) {
                setMessage(wizardText("startProject.validationRequired", "Complete the required selections."));
                return false;
            }
        }

        if (index === 3) {
            const name = form.elements.full_name;
            const email = form.elements.email;
            const description = form.elements.description;
            const consent = form.querySelector('input[name="consent"]');

            if (!name.value.trim() || !email.value.trim() || !description.value.trim() || !consent.checked) {
                setMessage(wizardText("startProject.validationContact", "Complete your contact details and project description."));
                return false;
            }

            if (!email.checkValidity()) {
                setMessage(wizardText("startProject.validationEmail", "Enter a valid email address."));
                email.focus({ preventScroll: true });
                return false;
            }

            const referenceInput = form.elements.reference_url;
            if (referenceInput && referenceInput.value.trim()) {
                try {
                    const reference = new URL(referenceInput.value.trim());
                    if (!['http:', 'https:'].includes(reference.protocol)) throw new Error('Invalid protocol');
                } catch (error) {
                    setMessage(wizardText("startProject.validationReference", "Use a valid http or https reference link."));
                    referenceInput.focus({ preventScroll: true });
                    return false;
                }
            }

            if (description.value.trim().length < 20 || description.value.length > 3000) {
                setMessage(wizardText("startProject.descriptionHint", "Description must contain 20 to 3,000 characters."));
                description.focus({ preventScroll: true });
                return false;
            }
        }

        return true;
    }

    function showStep(index, shouldScroll = true) {
        currentStep = Math.max(0, Math.min(index, panels.length - 1));

        panels.forEach((panel, panelIndex) => {
            const active = panelIndex === currentStep;
            panel.classList.toggle("is-active", active);
            panel.hidden = !active;
        });

        indicators.forEach((indicator, indicatorIndex) => {
            indicator.classList.toggle("is-active", indicatorIndex === currentStep);
            indicator.classList.toggle("is-complete", indicatorIndex < currentStep);
            if (indicatorIndex === currentStep) {
                indicator.setAttribute("aria-current", "step");
            } else {
                indicator.removeAttribute("aria-current");
            }
        });

        if (stepNumber) stepNumber.textContent = String(currentStep + 1).padStart(2, "0");
        if (progressBar) progressBar.style.width = `${((currentStep + 1) / panels.length) * 100}%`;
        if (currentTitle) currentTitle.textContent = wizardText(titleKeys[currentStep], "Project details");

        if (currentStep === 3) {
            const turnstileContainer = form.querySelector("[data-turnstile-container]");
            if (turnstileContainer) window.renderKnowmeTurnstile?.(turnstileContainer);
        }

        previousButton.hidden = currentStep === 0;
        nextButton.hidden = currentStep === panels.length - 1;
        submitButton.hidden = currentStep !== panels.length - 1;
        setMessage("");
        updateSummary();

        const card = form.closest(".sp-form-card");
        if (shouldScroll && card) {
            // Keep the wizard below the fixed navigation instead of hiding its heading behind it.
            const topbar = document.querySelector(".topbar");
            const topbarHeight = topbar ? topbar.getBoundingClientRect().height : 0;
            const targetTop = card.getBoundingClientRect().top + window.scrollY - topbarHeight - 22;
            window.scrollTo({ top: Math.max(0, targetTop), behavior: "smooth" });
        }
    }

    function labelsFor(name) {
        return Array.from(form.querySelectorAll(`input[name="${name}"]:checked`)).map((input) => {
            if (input.dataset.spModelTitle) return input.dataset.spModelTitle;
            const label = input.closest("label");
            if (!label) return input.value;
            const visibleText = label.querySelector("strong, span[data-i18n]");
            return (visibleText ? visibleText.textContent : label.innerText).replace(/\s+/g, " ").trim();
        });
    }

    function updateSummary() {
        const selectedModelCount = form.querySelectorAll('input[name="selected_3d_models"]:checked').length;
        const assetCount = form.querySelector("[data-sp-asset-count]");
        if (assetCount) {
            const countLabel = wizardText("startProject.modelsSelected", "selected");
            assetCount.textContent = `${selectedModelCount} ${countLabel}`;
        }
        if (!summaryContent) return;
        const values = [
            ...labelsFor("website_type"),
            ...labelsFor("website_goal"),
            ...labelsFor("design_style"),
            ...labelsFor("layout_style"),
            ...labelsFor("font_style"),
            ...labelsFor("animation_level"),
            ...labelsFor("pages_scope"),
            ...labelsFor("required_pages"),
            ...labelsFor("features"),
            ...labelsFor("security_requirements"),
            ...labelsFor("selected_3d_models"),
            ...labelsFor("budget"),
            ...labelsFor("deadline")
        ].filter(Boolean);
        const preferredDomain = form.elements.preferred_domain?.value.trim();
        if (preferredDomain) values.push(`Domain: ${preferredDomain}`);

        const uniqueValues = Array.from(new Set(values));
        if (!uniqueValues.length) {
            summaryContent.textContent = wizardText("startProject.summaryEmpty", "Your selections will appear here.");
            return;
        }

        summaryContent.replaceChildren();
        uniqueValues.forEach((value) => {
            const chip = document.createElement("span");
            chip.className = "sp-summary-chip";
            chip.textContent = value;
            summaryContent.appendChild(chip);
        });
    }

    // Live visual canvas: every relevant selection updates the reference image,
    // visual treatment, URL, copy and device frame immediately.
    const previewScreen = document.getElementById("spPreviewScreen");
    const previewImage = document.getElementById("spPreviewReference");
    const previewUrl = document.getElementById("spPreviewUrl");
    const previewTypeLabel = document.getElementById("spPreviewTypeLabel");
    const previewStyleLabel = document.getElementById("spPreviewStyleLabel");
    const previewHeading = document.getElementById("spPreviewHeadingText");
    const previewDescription = document.getElementById("spPreviewDescription");
    const previewEyebrow = document.getElementById("spPreviewEyebrow");
    const previewMeta = document.getElementById("spPreviewStyle");
    const previewLayout = document.getElementById("spPreviewLayoutValue");
    const previewFont = document.getElementById("spPreviewFontValue");
    const previewMotion = document.getElementById("spPreviewMotionValue");
    const previewDeviceButtons = Array.from(document.querySelectorAll("[data-sp-preview-device]"));

    const typeImageFiles = {
        business: "business.png",
        portfolio: "portfolio.png",
        ecommerce: "ecommerce.png",
        landing: "landing.png",
        webapp: "webapp.png",
        other: "custom.png"
    };
    const previewCopy = {
        en: {
            business: ["A clearer way to grow your business.", "A polished company website with clear services, trust signals and contact paths."],
            portfolio: ["Make your work impossible to miss.", "A focused portfolio that gives your projects, story and skills room to stand out."],
            ecommerce: ["Turn great products into a better store.", "A product-led storefront with strong visuals, clear categories and a smoother buying path."],
            landing: ["One page. One clear next step.", "A focused landing page designed to explain your offer and guide visitors to act."],
            webapp: ["A digital product built around your workflow.", "A functional interface for accounts, dashboards, data and custom application logic."],
            other: ["Let's shape the right solution together.", "A flexible concept that can be refined around your idea and project goals."]
        },
        ru: {
            business: ["Понятный сайт для роста бизнеса.", "Профессиональный сайт компании с услугами, доверием и удобными контактами."],
            portfolio: ["Покажите свои работы убедительно.", "Портфолио, в котором проекты, опыт и навыки получают главное место."],
            ecommerce: ["Превратите товары в удобный магазин.", "Витрина с понятными категориями, выразительными товарами и удобным путём покупки."],
            landing: ["Одна страница. Одно ясное действие.", "Целевая страница, которая объясняет предложение и направляет посетителя к действию."],
            webapp: ["Цифровой продукт под ваши процессы.", "Интерфейс для аккаунтов, панелей управления, данных и собственной логики приложения."],
            other: ["Вместе определим подходящее решение.", "Гибкая концепция, которую можно уточнить под вашу идею и цели проекта."]
        },
        hy: {
            business: ["Հստակ կայք՝ բիզնեսի աճի համար։", "Պրոֆեսիոնալ ընկերության կայք՝ ծառայություններով, վստահության ազդակներով և կապի հարմար ուղիներով։"],
            portfolio: ["Աշխատանքներդ ներկայացրու ազդեցիկ։", "Պորտֆոլիո, որտեղ նախագծերը, փորձն ու հմտությունները ստանում են գլխավոր տեղը։"],
            ecommerce: ["Ապրանքները վերածիր հարմար խանութի։", "Ապրանքների ցուցադրություն՝ հստակ բաժիններով և գնման հասկանալի ճանապարհով։"],
            landing: ["Մեկ էջ։ Մեկ հստակ գործողություն։", "Նպատակային էջ, որը ներկայացնում է առաջարկը և այցելուին տանում հաջորդ քայլին։"],
            webapp: ["Թվային արտադրանք՝ քո աշխատանքային հոսքի համար։", "Հաշիվների, վահանակների, տվյալների և անհատական տրամաբանության ինտերֆեյս։"],
            other: ["Միասին կգտնենք ճիշտ լուծումը։", "Ճկուն գաղափարային ուղղություն, որը կհստակեցնենք քո նպատակի և պահանջների շուրջ։"]
        }
    };
    const previewStyleNames = {
        en: { modern: "MODERN", minimal: "MINIMAL", corporate: "CORPORATE", luxury: "LUXURY", creative: "CREATIVE", futuristic: "FUTURISTIC", reference: "REFERENCE" },
        ru: { modern: "СОВРЕМЕННЫЙ", minimal: "МИНИМАЛИЗМ", corporate: "КОРПОРАТИВНЫЙ", luxury: "ПРЕМИУМ", creative: "КРЕАТИВНЫЙ", futuristic: "ФУТУРИСТИЧНЫЙ", reference: "РЕФЕРЕНС" },
        hy: { modern: "ԺԱՄԱՆԱԿԱԿԻՑ", minimal: "ՄԻՆԻՄԱԼ", corporate: "ԿՈՐՊՈՐԱՏԻՎ", luxury: "ՊՐԵՄԻՈՒՄ", creative: "ԿՐԵԱՏԻՎ", futuristic: "ՖՈՒՏՈՒՐԻՍՏԻԿ", reference: "ՕՐԻՆԱԿ" }
    };
    const previewLayoutNames = {
        en: { balanced: "BALANCED LAYOUT", editorial: "EDITORIAL LAYOUT", grid: "GRID LAYOUT", immersive: "IMMERSIVE LAYOUT" },
        ru: { balanced: "СБАЛАНСИРОВАННЫЙ МАКЕТ", editorial: "РЕДАКЦИОННЫЙ МАКЕТ", grid: "СЕТКА", immersive: "ПОГРУЖАЮЩИЙ МАКЕТ" },
        hy: { balanced: "ՀԱՎԱՍԱՐԱԿՇՌՎԱԾ ԿԱՌՈՒՑՎԱԾՔ", editorial: "ԽՄԲԱԳՐԱԿԱՆ ԿԱՌՈՒՑՎԱԾՔ", grid: "ՑԱՆՑԱՅԻՆ ԿԱՌՈՒՑՎԱԾՔ", immersive: "ԸՆԿՂՄՈՂ ԿԱՌՈՒՑՎԱԾՔ" }
    };
    const previewFontNames = {
        en: { modern: "MODERN TYPE", geometric: "GEOMETRIC TYPE", editorial: "EDITORIAL TYPE", technical: "TECHNICAL TYPE" },
        ru: { modern: "СОВРЕМЕННАЯ ТИПОГРАФИКА", geometric: "ГЕОМЕТРИЧЕСКИЙ ШРИФТ", editorial: "РЕДАКЦИОННЫЙ ШРИФТ", technical: "ТЕХНИЧЕСКИЙ ШРИФТ" },
        hy: { modern: "ԺԱՄԱՆԱԿԱԿԻՑ ՏԱՌԱՏԵՍԱԿ", geometric: "ԵՐԿՐԱՉԱՓԱԿԱՆ ՏԱՌԱՏԵՍԱԿ", editorial: "ԽՄԲԱԳՐԱԿԱՆ ՏԱՌԱՏԵՍԱԿ", technical: "ՏԵԽՆԻԿԱԿԱՆ ՏԱՌԱՏԵՍԱԿ" }
    };
    const previewMotionNames = {
        en: { subtle: "SUBTLE MOTION", expressive: "EXPRESSIVE MOTION", none: "NO MOTION" },
        ru: { subtle: "ЛЁГКАЯ АНИМАЦИЯ", expressive: "АКТИВНАЯ АНИМАЦИЯ", none: "БЕЗ АНИМАЦИИ" },
        hy: { subtle: "ՆՈՒՐԲ ԱՆԻՄԱՑԻԱ", expressive: "ԱՐՏԱՀԱՅՏԻՉ ԱՆԻՄԱՑԻԱ", none: "ԱՌԱՆՑ ԱՆԻՄԱՑԻԱՅԻ" }
    };
    let previewImageKey = "business.png";
    let previewImageFallbackUsed = false;

    function activeLanguage() {
        const candidate = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
        return ["en", "ru", "hy"].includes(candidate) ? candidate : "en";
    }

    function checkedValue(name, fallback) {
        return form.querySelector(`input[name="${name}"]:checked`)?.value || fallback;
    }

    function getPreviewImagePath(fileName, alternate = false) {
        const folder = alternate ? "js/images/project-previews" : "images/project-previews";
        return `/static/${folder}/${fileName}`;
    }

    function updatePreviewImage(fileName) {
        if (!previewImage) return;
        const desiredPath = getPreviewImagePath(fileName, false);
        const nextSrc = `${desiredPath}?v=5`;
        if (previewImage.dataset.previewFile === fileName && previewImage.complete && previewImage.naturalWidth > 0) {
            previewImage.classList.remove("is-changing");
            return;
        }
        previewImage.dataset.previewFile = fileName;
        previewImageFallbackUsed = false;
        previewImage.classList.remove("is-changing");
        void previewImage.offsetWidth;
        previewImage.classList.add("is-changing");
        previewImage.onerror = () => {
            if (previewImageFallbackUsed) return;
            previewImageFallbackUsed = true;
            previewImage.src = `${getPreviewImagePath(fileName, true)}?v=5`;
        };
        previewImage.onload = () => previewImage.classList.remove("is-changing");
        if (previewImage.getAttribute("src") !== nextSrc) {
            previewImage.src = nextSrc;
        } else if (previewImage.complete && previewImage.naturalWidth > 0) {
            previewImage.classList.remove("is-changing");
        }
        previewImage.alt = `${previewTypeLabel?.textContent || "Website"} visual website reference`;
    }

    // Recover the six choice-card images if an older manual extraction placed
    // them in static/js/images/project-previews instead of the canonical folder.
    document.querySelectorAll(".sp-type-preview-image, .sp-style-preview img").forEach((image) => {
        if (image.dataset.spFallbackReady === "true") return;
        image.dataset.spFallbackReady = "true";
        image.addEventListener("error", () => {
            if (image.dataset.spFallbackUsed === "true") return;
            image.dataset.spFallbackUsed = "true";
            const fileName = (image.getAttribute("src") || "").split("/").pop().split("?")[0];
            if (fileName) image.src = `/static/js/images/project-previews/${fileName}?v=5`;
        }, { once: true });
    });

    function updateLivePreview() {
        if (!previewScreen) return;
        const type = checkedValue("website_type", "business");
        const style = checkedValue("design_style", "modern");
        const layout = checkedValue("layout_style", "balanced");
        const font = checkedValue("font_style", "modern");
        const motion = checkedValue("animation_level", "subtle");
        const lang = activeLanguage();
        const languageCopy = previewCopy[lang] || previewCopy.en;

        // Keep the selected site category as the content reference. Style changes
        // are reflected by the live CSS theme, typography and motion attributes,
        // rather than silently replacing a portfolio with an unrelated template.
        previewImageKey = typeImageFiles[type] || "custom.png";

        const labels = labelsFor("website_type");
        const typeLabel = labels[0] || wizardText("startProject.typeBusiness", "Business website");
        const styleLabel = (previewStyleNames[lang] || previewStyleNames.en)[style] || style.toUpperCase();
        const layoutName = (previewLayoutNames[lang] || previewLayoutNames.en)[layout] || layout.toUpperCase();
        const fontName = (previewFontNames[lang] || previewFontNames.en)[font] || font.toUpperCase();
        const motionName = (previewMotionNames[lang] || previewMotionNames.en)[motion] || motion.toUpperCase();
        const copy = languageCopy[type] || languageCopy.business;
        const domain = (form.elements.preferred_domain?.value || "").trim();
        const brand = (form.elements.company?.value || form.elements.company_name?.value || "").trim();
        const primary = form.elements.primary_color?.value || "#ef4444";
        const secondary = form.elements.secondary_color?.value || "#1677ff";

        previewScreen.dataset.style = style;
        previewScreen.dataset.layout = layout;
        previewScreen.dataset.font = font;
        previewScreen.dataset.motion = motion;
        previewScreen.dataset.type = type;
        previewScreen.style.setProperty("--sp-preview-primary", primary);
        previewScreen.style.setProperty("--sp-preview-secondary", secondary);

        if (previewTypeLabel) previewTypeLabel.textContent = typeLabel.toUpperCase();
        if (previewStyleLabel) previewStyleLabel.textContent = styleLabel;
        if (previewHeading) previewHeading.textContent = copy[0];
        if (previewDescription) previewDescription.textContent = copy[1];
        if (previewEyebrow) previewEyebrow.textContent = `${typeLabel.toUpperCase()} / ${styleLabel}`;
        if (previewUrl) previewUrl.textContent = domain || "your-domain.com";
        if (previewMeta) previewMeta.textContent = `${typeLabel.toUpperCase()} / ${styleLabel} / ${layoutName}`;
        if (previewLayout) previewLayout.textContent = layoutName;
        if (previewFont) previewFont.textContent = fontName;
        if (previewMotion) previewMotion.textContent = motionName;
        const brandNode = document.getElementById("spPreviewBrand");
        if (brandNode) brandNode.textContent = brand ? brand.toUpperCase() : "YOUR BRAND";
        updatePreviewImage(previewImageKey);

        previewScreen.classList.remove("is-updating");
        void previewScreen.offsetWidth;
        previewScreen.classList.add("is-updating");
    }

    function setPreviewDevice(device) {
        const preview = document.querySelector(".sp-live-preview");
        if (!preview) return;
        const safeDevice = ["desktop", "tablet", "mobile"].includes(device) ? device : "desktop";
        preview.dataset.previewDevice = safeDevice;
        preview.classList.toggle("is-mobile", safeDevice === "mobile");
        preview.classList.toggle("is-tablet", safeDevice === "tablet");
        preview.classList.toggle("is-desktop", safeDevice === "desktop");
        previewDeviceButtons.forEach((button) => {
            const active = button.dataset.spPreviewDevice === safeDevice;
            button.classList.toggle("is-active", active);
            button.setAttribute("aria-pressed", String(active));
        });
        // Keep the selected device visible and prevent a narrow phone/tablet frame
        // from overflowing the preview column on touch-sized viewports.
        preview.style.setProperty("--sp-preview-device", safeDevice);
    }

    previewDeviceButtons.forEach((button) => {
        button.addEventListener("click", () => setPreviewDevice(button.dataset.spPreviewDevice || "desktop"));
    });

    // Let translations update first, then refresh the visual preview.
    document.addEventListener("knowme:languagechange", () => window.requestAnimationFrame(() => updateLivePreview()));

    previousButton.addEventListener("click", () => showStep(currentStep - 1));

    nextButton.addEventListener("click", () => {
        if (validateStep(currentStep)) showStep(currentStep + 1);
    });

    form.addEventListener("change", (event) => {
        updateSummary();
        updateLivePreview(event.target);
    });
    form.addEventListener("input", (event) => {
        updateSummary();
        updateLivePreview(event.target);
    });
    document.addEventListener("knowme:languagechange", () => {
        if (currentTitle) currentTitle.textContent = wizardText(titleKeys[currentStep], "Project details");
        updateSummary();
        window.requestAnimationFrame(() => updateLivePreview());
    });

    form.addEventListener("submit", (event) => {
        if (currentStep !== panels.length - 1) {
            event.preventDefault();
            while (currentStep < panels.length - 1) {
                if (!validateStep(currentStep)) return;
                currentStep += 1;
            }
            showStep(currentStep);
            return;
        }

        if (!validateStep(currentStep)) {
            event.preventDefault();
        }
    });

    // Reveal effects only enhance presentation; the form remains usable if observers are unavailable.
    const revealItems = document.querySelectorAll(".sp-reveal");
    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (entry.isIntersecting) {
                    entry.target.classList.add("is-revealed");
                    observer.unobserve(entry.target);
                }
            });
        }, { threshold: 0.08 });
        revealItems.forEach((item) => observer.observe(item));
    } else {
        revealItems.forEach((item) => item.classList.add("is-revealed"));
    }

    // Do not auto-scroll to the form on page load; let the complete hero heading remain visible.
    showStep(0, false);
    updateSummary();
    updateLivePreview();
    setPreviewDevice("desktop");
})();


/* =========================================================
   START PROJECT — LOCALIZED WATER-RIPPLE HEADLINE TEXT
========================================================= */
(function syncStartProjectRippleText() {
    "use strict";
    const title = document.getElementById("sp3dHeroTitle");
    if (!title) return;
    const sync = () => title.setAttribute("data-ripple-text", (title.textContent || "").trim());
    sync();
    document.addEventListener("knowme:languagechange", () => window.requestAnimationFrame(sync));
})();


/* Route-only pointer water motion is owned by start_project_3d.js. */

/* =========================================================
   START PROJECT — LIVE MOBILE HEADER OFFSET
   Measures the two-row fixed navigation on phones so the
   configurator never starts underneath the header.
========================================================= */

(function syncStartProjectHeaderOffset() {
    "use strict";

    const page = document.querySelector(".start-project-page");
    const topbar = document.querySelector(".topbar");
    if (!page || !topbar) return;

    const updateOffset = () => {
        const height = Math.ceil(topbar.getBoundingClientRect().height);
        page.style.setProperty("--sp-topbar-height", `${height}px`);
    };

    updateOffset();

    if ("ResizeObserver" in window) {
        const observer = new ResizeObserver(updateOffset);
        observer.observe(topbar);
        window.addEventListener("pagehide", () => observer.disconnect(), { once: true });
    }

    window.addEventListener("resize", updateOffset, { passive: true });

    if (window.visualViewport) {
        window.visualViewport.addEventListener("resize", updateOffset, { passive: true });
    }
})();


/* =========================================================
   KNOWME BRAND — BLUE M ACCENT IN THE GLOBAL NAVIGATION
   Wraps the existing logo text without replacing other markup.
========================================================= */
(function accentKnowmeLogoM() {
    "use strict";
    const logo = document.querySelector(".topbar .logo");
    if (!logo || logo.querySelector(".logo-m-accent")) return;

    // The K is already a separate .logo-k span in base.html, so the text node
    // contains NOWME rather than KNOWME. Handle both markup variants safely.
    const hasSeparateK = Boolean(logo.querySelector(".logo-k"));
    const targetPattern = hasSeparateK ? /NOWME/i : /KNOWME/i;
    const mOffset = hasSeparateK ? 3 : 4;
    const walker = document.createTreeWalker(logo, NodeFilter.SHOW_TEXT);
    const textNodes = [];
    while (walker.nextNode()) textNodes.push(walker.currentNode);

    for (const node of textNodes) {
        const value = node.nodeValue || "";
        const match = targetPattern.exec(value);
        if (!match) continue;

        const mIndex = match.index + mOffset;
        const beforeM = value.slice(0, mIndex);
        const afterM = value.slice(mIndex + 1);
        const accent = document.createElement("span");
        accent.className = "logo-m-accent";
        accent.textContent = value.charAt(mIndex);

        const fragment = document.createDocumentFragment();
        if (beforeM) fragment.appendChild(document.createTextNode(beforeM));
        fragment.appendChild(accent);
        if (afterM) fragment.appendChild(document.createTextNode(afterM));
        node.replaceWith(fragment);
        break;
    }
})();



/* Keep the compact K × C collaboration mark beside the language selector. */
(function mountKnowmeCodexNavMark() {
    "use strict";
    const mark = document.querySelector(".start-project-page .sp3d-kc-corner");
    const languageSwitcher = document.querySelector(".topbar .language-switcher");
    if (!mark || !languageSwitcher || mark.dataset.navMounted === "true") return;
    mark.dataset.navMounted = "true";
    mark.classList.add("sp3d-kc-nav-mark");
    languageSwitcher.appendChild(mark);
})();

/* KNOWME EXTERNAL AGENT LAUNCHER + PRIVATE PREVIEW EXTENSIONS (merged into the existing global script). */

/*
 * KNOWME Agent launcher.
 * The header control is available on every public route. Three.js is loaded
 * lazily for this small decorative scene; connection/authentication remains
 * server-side and is never simulated by this UI.
 */
function initKnowmeAgentMenu() {
    if (document.getElementById("knAgentMenuRoot")) return;

    const utility = document.querySelector(".topbar .header-utility");
    if (!utility || window.location.pathname.startsWith("/admin")) return;

    const connectionsUrl = utility.dataset.aiConnectionsUrl || "/ai-connections";
    const startProjectUrl = utility.dataset.startProjectUrl || "/start-project";

    const translations = {
        en: {
            open: "Open AI Agent settings",
            close: "Close AI Agent settings",
            kicker: "KNOWME STUDIO · AGENT ECOSYSTEM",
            subkicker: "ONE WORKSPACE · YOUR CHOICE OF AI",
            title: "Bring your AI agent into KNOWME.",
            copy: "Choose the AI assistant you already use. Connect it to a KNOWME website project, let it help build and refine the site, then review the result in your private workspace.",
            choose: "Choose your AI workspace",
            examples: "Compatible clients",
            chatgpt: "ChatGPT",
            claude: "Claude",
            cursor: "Grok Build",
            other: "Another agent",
            chatgptNote: "OpenAI assistant",
            claudeNote: "Anthropic assistant",
            cursorNote: "Grok Build coding app",
            otherNote: "Other compatible client",
            chooseHint: "Select the AI tool you want to connect.",
            selectedHint: "Selected: {name}. Continue to see the connection steps for your project.",
            connect: "Continue to connect",
            project: "Create a website project",
            footnote: "Your agent can only access the project and actions you approve. Public publishing stays under your control.",
            noClient: "Choose one of the AI clients above to continue.",
        },
        hy: {
            open: "Բացել AI Agent կարգավորումները",
            close: "Փակել AI Agent կարգավորումները",
            kicker: "KNOWME STUDIO · AGENT ՄԻՋԱՎԱՅՐ",
            subkicker: "ՄԵԿ ԱՇԽԱՏԱՆՔԱՅԻՆ ՄԻՋԱՎԱՅՐ · ՔՈ ԸՆՏՐԱԾ AI-Ն",
            title: "Միացրու քո AI Agent-ը KNOWME-ին։",
            copy: "Ընտրիր այն AI օգնականը, որն արդեն օգտագործում ես։ Միացրու այն KNOWME-ի կայքի նախագծին, թույլ տուր կառուցել և կատարելագործել կայքը, ապա ստուգիր արդյունքը քո անձնական աշխատանքային միջավայրում։",
            choose: "Ընտրիր քո AI հարթակը",
            examples: "Համատեղելի հաճախորդներ",
            chatgpt: "ChatGPT",
            claude: "Claude",
            cursor: "Grok Build",
            other: "Այլ Agent",
            chatgptNote: "OpenAI օգնական",
            claudeNote: "Anthropic օգնական",
            cursorNote: "Grok Build ծրագրավորման միջավայր",
            otherNote: "Այլ համատեղելի հաճախորդ",
            chooseHint: "Ընտրիր այն AI գործիքը, որը ցանկանում ես միացնել։",
            selectedHint: "Ընտրված է՝ {name}։ Շարունակիր՝ նախագծիդ միացման քայլերը տեսնելու համար։",
            connect: "Շարունակել միացումը",
            project: "Ստեղծել կայքի նախագիծ",
            footnote: "Agent-ը կարող է հասանելիություն ստանալ միայն քո հաստատած նախագծին և գործողություններին։ Հանրային հրապարակումը մնում է քո վերահսկողության տակ։",
            noClient: "Շարունակելու համար ընտրիր վերևի AI գործիքներից մեկը։",
        },
        ru: {
            open: "Открыть настройки AI Agent",
            close: "Закрыть настройки AI Agent",
            kicker: "KNOWME STUDIO · ЭКОСИСТЕМА AGENT",
            subkicker: "ОДНО РАБОЧЕЕ ПРОСТРАНСТВО · ВАШ ВЫБОР AI",
            title: "Подключите своего AI-агента к KNOWME.",
            copy: "Выберите AI-помощника, которым уже пользуетесь. Подключите его к проекту сайта KNOWME, позвольте ему создавать и улучшать сайт, а затем проверьте результат в личном рабочем пространстве.",
            choose: "Выберите свою AI-платформу",
            examples: "Совместимые клиенты",
            chatgpt: "ChatGPT",
            claude: "Claude",
            cursor: "Grok Build",
            other: "Другой Agent",
            chatgptNote: "Помощник OpenAI",
            claudeNote: "Помощник Anthropic",
            cursorNote: "Среда разработки Grok Build",
            otherNote: "Другой совместимый клиент",
            chooseHint: "Выберите AI-инструмент для подключения.",
            selectedHint: "Выбрано: {name}. Продолжите, чтобы увидеть шаги подключения к проекту.",
            connect: "Продолжить подключение",
            project: "Создать проект сайта",
            footnote: "Агент получит доступ только к проекту и действиям, которые вы разрешите. Публичная публикация остаётся под вашим контролем.",
            noClient: "Для продолжения выберите один из AI-инструментов выше.",
        },
    };

    const currentLanguage = () => {
        const active = utility.closest(".topbar")?.querySelector(".lang-btn.active")?.dataset.lang;
        const stored = (() => { try { return localStorage.getItem("knowme-language"); } catch { return null; } })();
        const lang = String(active || stored || document.documentElement.lang || "en").slice(0, 2).toLowerCase();
        return Object.prototype.hasOwnProperty.call(translations, lang) ? lang : "en";
    };

    const root = document.createElement("div");
    root.id = "knAgentMenuRoot";

    const launcher = document.createElement("button");
    launcher.type = "button";
    launcher.className = "kn-agent-launcher";
    launcher.setAttribute("aria-expanded", "false");
    launcher.setAttribute("aria-controls", "knAgentOverlay");
    launcher.setAttribute("aria-haspopup", "dialog");
    launcher.innerHTML = '<canvas class="kn-agent-launcher-canvas" aria-hidden="true"></canvas><span class="kn-agent-launcher-mark" aria-hidden="true"><i class="kn-agent-launcher-line"></i><i class="kn-agent-launcher-line"></i><i class="kn-agent-launcher-line"></i></span><span class="kn-agent-launcher-label"></span>';
    utility.appendChild(launcher);

    const overlay = document.createElement("div");
    overlay.id = "knAgentOverlay";
    overlay.className = "kn-agent-overlay";
    overlay.setAttribute("aria-hidden", "true");
    overlay.innerHTML = `
      <section class="kn-agent-dialog" role="dialog" aria-modal="true" aria-labelledby="knAgentTitle" aria-describedby="knAgentCopy" tabindex="-1">
        <canvas class="kn-agent-dialog-scene" aria-hidden="true"></canvas>
        <button type="button" class="kn-agent-dialog-close" aria-label="Close">×</button>
        <div class="kn-agent-dialog-topline">
          <span class="kn-agent-dialog-orb" aria-hidden="true"><i class="kn-agent-dialog-orb-core"></i></span>
          <span><span class="kn-agent-dialog-kicker"></span><span class="kn-agent-dialog-subkicker"></span></span>
        </div>
        <h2 class="kn-agent-dialog-title" id="knAgentTitle"></h2>
        <p class="kn-agent-dialog-copy" id="knAgentCopy"></p>
        <div class="kn-agent-provider-heading"><strong class="kn-agent-provider-label"></strong><span class="kn-agent-provider-caption"></span></div>
        <!-- Brand marks identify the selected service: ChatGPT, Claude, and the Cursor mark retained by Grok Build. -->
        <div class="kn-agent-providers" role="group" aria-label="Choose an AI client">
          <button type="button" class="kn-agent-provider" data-agent-client="chatgpt" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true"><svg viewBox="0 0 16 16" width="23" height="23" xmlns="http://www.w3.org/2000/svg" focusable="false"><path fill="#F7FBFF" d="M13.67 6.1c.31-.89.24-1.87-.23-2.68c-.86-1.49-2.72-2.02-4.24-1.28A3.22 3.22 0 0 0 6.76 1C5.04 1 3.64 2.35 3.53 4.04c-.92.18-1.73.73-2.21 1.55C.46 7.08.93 8.96 2.34 9.9c-.31.89-.24 1.87.23 2.68c.6 1.04 1.7 1.62 2.82 1.62c.48 0 .97-.12 1.43-.34a3.21 3.21 0 0 0 2.44 1.13c1.72 0 3.12-1.35 3.23-3.04c.92-.18 1.73-.73 2.21-1.55c.86-1.49.39-3.37-1.02-4.31zm-1.1-2.18c.29.51.36 1.1.23 1.66l-2.55-1.47a.5.5 0 0 0-.5 0L6.5 5.99V4.84l3-1.73c1.07-.62 2.45-.25 3.07.82zM9.5 8.87L8 9.74l-1.5-.87V7.14L8 6.27l1.5.87zm-5-4.62C4.5 3.01 5.51 2 6.75 2c.58 0 1.13.23 1.55.63L5.75 4.1c-.15.09-.25.25-.25.43v3.75l-1-.58V4.24zM2.18 6.08c.29-.51.77-.86 1.32-1.03v2.94c0 .18.1.34.25.43L7 10.3l-1 .58l-3-1.73c-1.07-.62-1.44-2-.82-3.07m1.25 6c-.29-.51-.36-1.1-.23-1.66l2.55 1.47c.08.04.16.07.25.07s.17-.02.25-.07l3.25-1.88v1.15l-3 1.73c-1.07.62-2.45.25-3.07-.82zm8.07-.33c0 1.24-1.01 2.25-2.25 2.25c-.58 0-1.13-.23-1.55-.63l2.55-1.47c.15-.09.25-.25.25-.43V7.72l1 .58v3.46zm2.32-1.83c-.29-.51-.77-.86-1.32-1.03V8.01c0 .18-.1.34-.25.43L9 5.7l1-.58l3 1.73c1.07.62 1.44 2 .82 3.07"/></svg></span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">ChatGPT</span><small class="kn-agent-provider-note"></small></span></button>
          <button type="button" class="kn-agent-provider" data-agent-client="claude" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true"><svg viewBox="0 0 24 24" width="23" height="23" xmlns="http://www.w3.org/2000/svg" focusable="false"><path fill="#D97757" d="M11.376 24L10.776 23.544L10.44 22.8L10.776 21.312L11.16 19.392L11.472 17.856L11.76 15.96L11.928 15.336L11.904 15.288L11.784 15.312L10.344 17.28L8.16 20.232L6.432 22.056L6.024 22.224L5.304 21.864L5.376 21.192L5.784 20.616L8.16 17.568L9.6 15.672L10.536 14.592L10.512 14.448H10.464L4.128 18.576L3 18.72L2.496 18.264L2.568 17.52L2.808 17.28L4.704 15.96L9.432 13.32L9.504 13.08L9.432 12.96H9.192L8.4 12.912L5.712 12.84L3.384 12.744L1.104 12.624L0.528 12.504L0 11.784L0.048 11.424L0.528 11.112L1.224 11.16L2.736 11.28L5.016 11.424L6.672 11.52L9.12 11.784H9.504L9.552 11.616L9.432 11.52L9.336 11.424L6.96 9.84L4.416 8.16L3.072 7.176L2.352 6.672L1.992 6.216L1.848 5.208L2.496 4.488L3.384 4.56L3.6 4.608L4.488 5.304L6.384 6.768L8.88 8.616L9.24 8.904L9.408 8.808V8.736L9.24 8.472L7.896 6.024L6.456 3.528L5.808 2.496L5.64 1.872C5.576 1.656 5.544 1.416 5.544 1.152L6.288 0.144001L6.696 0L7.704 0.144001L8.112 0.504001L8.736 1.92L9.72 4.152L11.28 7.176L11.736 8.088L11.976 8.904L12.072 9.168H12.24V9.024L12.36 7.296L12.6 5.208L12.84 2.52L12.912 1.752L13.296 0.840001L14.04 0.360001L14.616 0.624001L15.096 1.32L15.024 1.752L14.76 3.6L14.184 6.504L13.824 8.472H14.04L14.28 8.208L15.264 6.912L16.92 4.848L17.64 4.032L18.504 3.12L19.056 2.688H20.088L20.832 3.816L20.496 4.992L19.44 6.336L18.552 7.464L17.28 9.168L16.512 10.536L16.584 10.632H16.752L19.608 10.008L21.168 9.744L22.992 9.432L23.832 9.816L23.928 10.2L23.592 11.016L21.624 11.496L19.32 11.952L15.888 12.768L15.84 12.792L15.888 12.864L17.424 13.008L18.096 13.056H19.728L22.752 13.272L23.544 13.8L24 14.424L23.928 14.928L22.704 15.528L21.072 15.144L17.232 14.232L15.936 13.92H15.744V14.016L16.848 15.096L18.84 16.896L21.36 19.224L21.48 19.8L21.168 20.28L20.832 20.232L18.624 18.552L17.76 17.808L15.84 16.2H15.72V16.368L16.152 17.016L18.504 20.544L18.624 21.624L18.456 21.96L17.832 22.176L17.184 22.056L15.792 20.136L14.376 17.952L13.224 16.008L13.104 16.104L12.408 23.352L12.096 23.712L11.376 24Z"/></svg></span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">Claude</span><small class="kn-agent-provider-note"></small></span></button>
          <button type="button" class="kn-agent-provider" data-agent-client="cursor" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true"><svg viewBox="0 0 466.73 532.09" width="22" height="24" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true"><path fill="#F7FBFF" d="M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z"/></svg></span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">Grok Build</span><small class="kn-agent-provider-note"></small></span></button>
          <button type="button" class="kn-agent-provider" data-agent-client="other" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true">＋</span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name"></span><small class="kn-agent-provider-note"></small></span></button>
        </div>
        <p class="kn-agent-selection-note" role="status" aria-live="polite"></p>
        <div class="kn-agent-dialog-actions">
          <a class="kn-agent-primary" href="#" aria-disabled="true"><span class="kn-agent-primary-label"></span><span aria-hidden="true">→</span></a>
          <a class="kn-agent-secondary"></a>
        </div>
        <p class="kn-agent-dialog-footnote"></p>
      </section>`;
    root.appendChild(overlay);
    document.body.appendChild(root);

    const closeButton = overlay.querySelector(".kn-agent-dialog-close");
    const dialog = overlay.querySelector(".kn-agent-dialog");
    const primary = overlay.querySelector(".kn-agent-primary");
    const selectionNote = overlay.querySelector(".kn-agent-selection-note");
    const providerButtons = Array.from(overlay.querySelectorAll("[data-agent-client]"));
    const dialogSceneCanvas = overlay.querySelector(".kn-agent-dialog-scene");
    let dialogSceneController = null;
    let dialogScenePromise = null;
    let selectedClient = "";
    let language = currentLanguage();

    function activateDialogScene() {
        if (dialogSceneController) {
            dialogSceneController.start();
            return;
        }
        if (dialogScenePromise) return;
        dialogScenePromise = mountAgentDialogScene(dialogSceneCanvas, dialog)
            .then((controller) => {
                dialogSceneController = controller;
                if (overlay.classList.contains("is-open")) controller?.start();
            })
            .catch((error) => {
                dialogSceneCanvas?.classList.add("kn-agent-scene-fallback");
                if (window.console?.debug) console.debug("KNOWME Agent scene fallback:", error?.message || "WebGL unavailable");
            });
    }
    const t = (key) => translations[language][key] || translations.en[key] || key;

    // `cursor` is a legacy internal provider key retained for existing grants/status data; the displayed product is Grok Build.
    const clientNames = { chatgpt: "ChatGPT", claude: "Claude", cursor: "Grok Build", other: "Other AI Agent" };
    const clientDisplayName = (client) => client === "other" ? t("other") : (clientNames[client] || t("other"));

    function renderText() {
        launcher.querySelector(".kn-agent-launcher-label").textContent = t(launcher.getAttribute("aria-expanded") === "true" ? "close" : "open");
        launcher.setAttribute("aria-label", t(launcher.getAttribute("aria-expanded") === "true" ? "close" : "open"));
        launcher.title = t(launcher.getAttribute("aria-expanded") === "true" ? "close" : "open");
        overlay.querySelector(".kn-agent-dialog-kicker").textContent = t("kicker");
        overlay.querySelector(".kn-agent-dialog-subkicker").textContent = t("subkicker");
        overlay.querySelector(".kn-agent-dialog-title").textContent = t("title");
        overlay.querySelector(".kn-agent-dialog-copy").textContent = t("copy");
        overlay.querySelector(".kn-agent-provider-label").textContent = t("choose");
        overlay.querySelector(".kn-agent-provider-caption").textContent = t("examples");
        overlay.querySelector('[data-agent-client="chatgpt"] .kn-agent-provider-note').textContent = t("chatgptNote");
        overlay.querySelector('[data-agent-client="claude"] .kn-agent-provider-note').textContent = t("claudeNote");
        overlay.querySelector('[data-agent-client="cursor"] .kn-agent-provider-note').textContent = t("cursorNote");
        overlay.querySelector('[data-agent-client="other"] .kn-agent-provider-name').textContent = t("other");
        overlay.querySelector('[data-agent-client="other"] .kn-agent-provider-note').textContent = t("otherNote");
        overlay.querySelector(".kn-agent-primary-label").textContent = t("connect");
        overlay.querySelector(".kn-agent-secondary").textContent = t("project");
        overlay.querySelector(".kn-agent-secondary").setAttribute("href", startProjectUrl);
        overlay.querySelector(".kn-agent-dialog-footnote").textContent = t("footnote");
        closeButton.setAttribute("aria-label", language === "hy" ? "Փակել" : language === "ru" ? "Закрыть" : "Close");
        if (selectedClient) {
            const name = clientDisplayName(selectedClient);
            selectionNote.textContent = t("selectedHint").replace("{name}", name);
        } else {
            selectionNote.textContent = t("chooseHint");
        }
    }

    function selectClient(client) {
        if (!Object.prototype.hasOwnProperty.call(clientNames, client)) return;
        selectedClient = client;
        providerButtons.forEach((button) => {
            button.setAttribute("aria-pressed", String(button.dataset.agentClient === client));
        });
        const target = new URL(connectionsUrl, window.location.href);
        target.searchParams.set("client", client);
        primary.href = target.pathname + target.search;
        primary.setAttribute("aria-disabled", "false");
        dialogSceneController?.highlight(client);
        renderText();
    }

    function openMenu() {
        launcher.setAttribute("aria-expanded", "true");
        overlay.classList.add("is-open");
        overlay.setAttribute("aria-hidden", "false");
        document.body.classList.add("kn-agent-menu-open");
        activateDialogScene();
        renderText();
        window.requestAnimationFrame(() => closeButton.focus());
    }

    function closeMenu(restoreFocus = false) {
        launcher.setAttribute("aria-expanded", "false");
        overlay.classList.remove("is-open");
        overlay.setAttribute("aria-hidden", "true");
        document.body.classList.remove("kn-agent-menu-open");
        dialogSceneController?.stop();
        if (restoreFocus) launcher.focus();
        renderText();
    }

    launcher.addEventListener("click", () => {
        launcher.getAttribute("aria-expanded") === "true" ? closeMenu() : openMenu();
    });
    closeButton.addEventListener("click", () => closeMenu(true));
    overlay.addEventListener("click", (event) => {
        if (event.target === overlay) closeMenu(true);
    });
    providerButtons.forEach((button) => {
        const previewClient = () => dialogSceneController?.highlight(button.dataset.agentClient);
        const restoreClient = () => dialogSceneController?.highlight(selectedClient);
        button.addEventListener("click", () => selectClient(button.dataset.agentClient));
        button.addEventListener("pointerenter", previewClient);
        button.addEventListener("pointerleave", restoreClient);
        button.addEventListener("focus", previewClient);
        button.addEventListener("blur", restoreClient);
    });
    primary.addEventListener("click", (event) => {
        if (!selectedClient) {
            event.preventDefault();
            selectionNote.textContent = t("noClient");
        }
    });
    document.addEventListener("keydown", (event) => {
        if (launcher.getAttribute("aria-expanded") !== "true") return;
        if (event.key === "Escape") {
            event.preventDefault();
            closeMenu(true);
            return;
        }
        if (event.key === "Tab") {
            const focusable = Array.from(dialog.querySelectorAll('button:not([disabled]), a[href]:not([aria-disabled="true"])'));
            if (!focusable.length) return;
            const first = focusable[0];
            const last = focusable[focusable.length - 1];
            if (event.shiftKey && document.activeElement === first) {
                event.preventDefault(); last.focus();
            } else if (!event.shiftKey && document.activeElement === last) {
                event.preventDefault(); first.focus();
            }
        }
    });

    document.addEventListener("knowme:languagechange", () => {
        language = currentLanguage();
        renderText();
    });
    document.addEventListener("click", (event) => {
        if (event.target.closest?.(".lang-btn")) {
            window.setTimeout(() => { language = currentLanguage(); renderText(); }, 0);
        }
    }, true);
    renderText();

    // Lazy Three.js: avoid loading the full renderer on a visitor's first page paint.
    const canvas = launcher.querySelector(".kn-agent-launcher-canvas");
    const startThree = () => mountAgentOrb(canvas, launcher);
    if ("requestIdleCallback" in window) window.requestIdleCallback(startThree, { timeout: 1600 });
    else window.setTimeout(startThree, 700);
}

async function mountAgentDialogScene(canvas, dialog) {
    const touchOrTablet = Boolean(window.matchMedia?.("(pointer: coarse)").matches)
        || Math.max(1, window.innerWidth || 1) <= 1024;
    if (touchOrTablet) {
        canvas?.classList.add("kn-agent-scene-fallback");
        return null;
    }
    if (!canvas || !canvas.isConnected || !window.WebGLRenderingContext) {
        canvas?.classList.add("kn-agent-scene-fallback");
        return null;
    }

    const THREE = await import("/static/js/vendor/three.module.js");
    if (!canvas.isConnected) return null;

    const renderer = new THREE.WebGLRenderer({
        canvas,
        alpha: true,
        antialias: true,
        depth: true,
        stencil: false,
        powerPreference: "low-power",
        premultipliedAlpha: true,
    });
    const graphicsQuality = window.KnowmeGraphicsQuality?.create(renderer, {
        onChange: (tier) => {
            if (ringB) ringB.visible = tier !== "low";
            if (starField) starField.visible = tier !== "low";
            if (coreMaterial) coreMaterial.roughness = tier === "low" ? 0.42 : 0.22;
        }
    });
    if (!graphicsQuality) renderer.setPixelRatio(Math.min(1.25, window.devicePixelRatio || 1));
    renderer.setClearColor(0x000000, 0);
    if ("outputColorSpace" in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;

    const scene = new THREE.Scene();
    const camera = new THREE.OrthographicCamera(-6, 6, 4.8, -4.8, 0.1, 80);
    camera.position.set(0, 0, 18);
    camera.lookAt(0, 0, 0);

    const ambient = new THREE.AmbientLight(0x9abfff, 1.15);
    scene.add(ambient);
    const keyLight = new THREE.PointLight(0x579dff, 3.4, 12, 2);
    keyLight.position.set(2.8, 2.4, 5);
    scene.add(keyLight);
    const warmLight = new THREE.PointLight(0xff668c, 1.75, 10, 2);
    warmLight.position.set(4.4, -1.6, 3);
    scene.add(warmLight);

    const network = new THREE.Group();
    network.position.set(2.45, 1.15, 0);
    scene.add(network);

    const resources = { geometries: [], materials: [] };
    const track = (geometry, material) => {
        resources.geometries.push(geometry);
        resources.materials.push(material);
        return new THREE.Mesh(geometry, material);
    };
    const coreMaterial = new THREE.MeshPhysicalMaterial({
        color: 0x8ac5ff,
        emissive: 0x1e438f,
        emissiveIntensity: 0.9,
        metalness: 0.62,
        roughness: 0.22,
        clearcoat: 0.95,
        clearcoatRoughness: 0.2,
        transparent: true,
        opacity: 0.94,
    });
    const initialQuality = graphicsQuality?.tier || "medium";
    const core = track(new THREE.IcosahedronGeometry(0.47, initialQuality === "high" ? 2 : initialQuality === "medium" ? 1 : 0), coreMaterial);
    network.add(core);

    const wireMaterial = new THREE.MeshBasicMaterial({ color: 0xb5dcff, wireframe: true, transparent: true, opacity: 0.22 });
    const wire = track(new THREE.IcosahedronGeometry(0.495, 1), wireMaterial);
    network.add(wire);

    const ringA = track(
        new THREE.TorusGeometry(0.78, 0.014, initialQuality === "high" ? 6 : 4,
            initialQuality === "high" ? 84 : initialQuality === "medium" ? 56 : 36),
        new THREE.MeshBasicMaterial({ color: 0x78b9ff, transparent: true, opacity: 0.72 })
    );
    ringA.rotation.set(0.92, 0.18, -0.34);
    network.add(ringA);
    const ringB = track(
        new THREE.TorusGeometry(0.96, 0.009, initialQuality === "high" ? 5 : 4,
            initialQuality === "high" ? 84 : initialQuality === "medium" ? 56 : 36),
        new THREE.MeshBasicMaterial({ color: 0xf17a9b, transparent: true, opacity: 0.56 })
    );
    ringB.visible = initialQuality !== "low";
    ringB.rotation.set(0.25, 1.02, 0.72);
    network.add(ringB);

    const clientDefinitions = [
        { id: "chatgpt", position: [-1.3, 0.76, 0.08], color: 0x8bc6ff },
        { id: "claude", position: [1.34, 0.72, 0.02], color: 0xffa77a },
        { id: "cursor", position: [-1.42, -0.82, -0.02], color: 0xc1a4ff },
        { id: "other", position: [1.42, -0.78, 0.04], color: 0x75e0d0 },
    ];
    const clientNodes = new Map();
    const clientLines = new Map();
    const nodeGeometry = new THREE.SphereGeometry(0.115,
        initialQuality === "high" ? 18 : initialQuality === "medium" ? 12 : 8,
        initialQuality === "high" ? 14 : initialQuality === "medium" ? 9 : 6);
    const nodeGlowGeometry = new THREE.SphereGeometry(0.19,
        initialQuality === "high" ? 16 : initialQuality === "medium" ? 10 : 7,
        initialQuality === "high" ? 12 : initialQuality === "medium" ? 8 : 5);
    resources.geometries.push(nodeGeometry, nodeGlowGeometry);

    clientDefinitions.forEach((definition) => {
        const nodeMaterial = new THREE.MeshStandardMaterial({
            color: definition.color,
            emissive: definition.color,
            emissiveIntensity: 0.28,
            metalness: 0.28,
            roughness: 0.3,
            transparent: true,
            opacity: 0.56,
        });
        resources.materials.push(nodeMaterial);
        const node = new THREE.Mesh(nodeGeometry, nodeMaterial);
        node.position.set(...definition.position);
        network.add(node);

        const glowMaterial = new THREE.MeshBasicMaterial({ color: definition.color, transparent: true, opacity: 0.10, depthWrite: false });
        resources.materials.push(glowMaterial);
        const glow = new THREE.Mesh(nodeGlowGeometry, glowMaterial);
        glow.position.copy(node.position);
        network.add(glow);

        const points = [new THREE.Vector3(0, 0, -0.02), new THREE.Vector3(...definition.position)];
        const lineGeometry = new THREE.BufferGeometry().setFromPoints(points);
        const lineMaterial = new THREE.LineBasicMaterial({ color: definition.color, transparent: true, opacity: 0.18 });
        resources.geometries.push(lineGeometry);
        resources.materials.push(lineMaterial);
        const line = new THREE.Line(lineGeometry, lineMaterial);
        network.add(line);
        clientNodes.set(definition.id, { node, glow, material: nodeMaterial, glowMaterial, color: definition.color });
        clientLines.set(definition.id, lineMaterial);
    });

    const starCount = initialQuality === "high" ? 54 : initialQuality === "medium" ? 32 : 14;
    const starPositions = new Float32Array(starCount * 3);
    for (let index = 0; index < starCount; index += 1) {
        starPositions[index * 3] = (Math.random() - 0.5) * 8.5;
        starPositions[index * 3 + 1] = (Math.random() - 0.5) * 6.6;
        starPositions[index * 3 + 2] = (Math.random() - 0.5) * 1.2 - 0.7;
    }
    const starGeometry = new THREE.BufferGeometry();
    starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
    const starMaterial = new THREE.PointsMaterial({ size: 0.018, color: 0xc5e0ff, transparent: true, opacity: 0.45, depthWrite: false });
    resources.geometries.push(starGeometry);
    resources.materials.push(starMaterial);
    const starField = new THREE.Points(starGeometry, starMaterial);
    starField.visible = initialQuality !== "low";
    network.add(starField);

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const staticMode = reducedMotion;
    let frame = 0;
    let lastFrame = 0;
    let previous = 0;
    let running = false;
    let disposed = false;
    let targetX = 0;
    let targetY = 0;
    let activeClient = "";

    const resize = () => {
        const width = Math.max(1, dialog.clientWidth);
        const height = Math.max(1, dialog.clientHeight);
        const aspect = width / height;
        const viewHeight = 9.6;
        camera.left = -viewHeight * aspect * 0.5;
        camera.right = viewHeight * aspect * 0.5;
        camera.top = viewHeight * 0.5;
        camera.bottom = -viewHeight * 0.5;
        camera.updateProjectionMatrix();
        if (graphicsQuality) graphicsQuality.refreshResolution();
        else renderer.setSize(width, height, false);
        if (!document.hidden && canvas.isConnected) renderer.render(scene, camera);
    };

    const render = (now = 0) => {
        frame = 0;
        if (disposed || !running || document.hidden || !canvas.isConnected) return;
        const frameInterval = graphicsQuality?.frameIntervalMs || 0;
        if (frameInterval && now - lastFrame < frameInterval) {
            frame = window.requestAnimationFrame(render);
            return;
        }
        const frameTime = previous ? now - previous : 1000 / 60;
        const delta = Math.min(frameTime / 1000, 0.05);
        previous = now;
        lastFrame = now;
        const selectedAngle = activeClient ? 0.18 : 0;
        network.rotation.y += delta * (staticMode ? 0 : 0.16);
        const pointerEase = 1 - Math.exp(-delta * 2.1);
        network.rotation.x += ((targetY * 0.055) - network.rotation.x) * pointerEase;
        network.rotation.z += ((targetX * 0.035 + selectedAngle) - network.rotation.z) * pointerEase;
        core.rotation.y += delta * (staticMode ? 0 : 0.32);
        core.rotation.x = Math.sin(now * 0.00045) * (staticMode ? 0 : 0.08);
        wire.rotation.y = -core.rotation.y * 0.72;
        ringA.rotation.z += delta * (staticMode ? 0 : 0.2);
        ringB.rotation.x += delta * (staticMode ? 0 : 0.14);
        for (let index = 0; index < clientDefinitions.length; index += 1) {
            const id = clientDefinitions[index].id;
            const { node, glow } = clientNodes.get(id);
            const isActive = activeClient ? id === activeClient : true;
            const pulse = staticMode ? 1 : 1 + Math.sin(now * 0.002 + (id.length * 0.7)) * 0.06;
            const scale = isActive && activeClient ? 1.28 * pulse : (activeClient ? 0.82 : pulse);
            node.scale.setScalar(scale);
            glow.scale.setScalar(isActive && activeClient ? 1.22 : 0.86);
        }
        if (graphicsQuality) graphicsQuality.render(scene, camera, frameTime, now);
        else renderer.render(scene, camera);
        frame = window.requestAnimationFrame(render);
    };

    const start = () => {
        if (disposed || running || document.hidden) return;
        running = true;
        previous = 0;
        lastFrame = 0;
        if (staticMode) renderer.render(scene, camera);
        else if (!frame) frame = window.requestAnimationFrame(render);
    };
    const stop = () => {
        running = false;
        if (frame) window.cancelAnimationFrame(frame);
        frame = 0;
        if (!document.hidden && canvas.isConnected) renderer.render(scene, camera);
    };
    const highlight = (client) => {
        activeClient = client && clientNodes.has(client) ? client : "";
        clientNodes.forEach(({ material, glowMaterial, color }, id) => {
            const active = !activeClient || id === activeClient;
            material.opacity = active ? (activeClient ? 0.98 : 0.62) : 0.24;
            material.emissiveIntensity = active ? (activeClient ? 0.95 : 0.3) : 0.08;
            glowMaterial.opacity = active ? (activeClient ? 0.30 : 0.11) : 0.035;
            glowMaterial.color.setHex(color);
        });
        clientLines.forEach((material, id) => {
            material.opacity = !activeClient ? 0.18 : id === activeClient ? 0.72 : 0.06;
        });
        if (!running && !document.hidden && canvas.isConnected) renderer.render(scene, camera);
    };
    const pointerMove = (event) => {
        const bounds = dialog.getBoundingClientRect();
        if (!bounds.width || !bounds.height) return;
        targetX = ((event.clientX - bounds.left) / bounds.width - 0.5) * 2;
        targetY = ((event.clientY - bounds.top) / bounds.height - 0.5) * 2;
    };
    const pointerLeave = () => { targetX = 0; targetY = 0; };
    const visibility = () => {
        if (document.hidden) stop();
        else if (dialog.closest(".kn-agent-overlay")?.classList.contains("is-open")) start();
    };
    const pageHide = () => dispose();
    const dispose = () => {
        if (disposed) return;
        disposed = true;
        stop();
        resizeObserver?.disconnect();
        if (!resizeObserver) window.removeEventListener("resize", resize);
        dialog.removeEventListener("pointermove", pointerMove);
        dialog.removeEventListener("pointerleave", pointerLeave);
        document.removeEventListener("visibilitychange", visibility);
        window.removeEventListener("pagehide", pageHide);
        resources.geometries.forEach((geometry) => geometry.dispose());
        resources.materials.forEach((material) => material.dispose());
        renderer.dispose();
    };

    dialog.addEventListener("pointermove", pointerMove, { passive: true });
    dialog.addEventListener("pointerleave", pointerLeave, { passive: true });
    document.addEventListener("visibilitychange", visibility);
    window.addEventListener("pagehide", pageHide, { once: true });
    let resizeObserver = null;
    if ("ResizeObserver" in window) {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(dialog);
    } else {
        window.addEventListener("resize", resize, { passive: true });
    }
    resize();

    return { start, stop, highlight, dispose };
}

async function mountAgentOrb(canvas, button) {
    if (!canvas || !canvas.isConnected || button.dataset.threeReady === "true") return;
    const touchOrTablet = Boolean(window.matchMedia?.("(pointer: coarse)").matches)
        || Math.max(1, window.innerWidth || 1) <= 1024;
    if (touchOrTablet) {
        button.classList.add("kn-agent-launcher-webgl-fallback");
        button.dataset.threeReady = "fallback";
        return;
    }
    button.dataset.threeReady = "true";

    let renderer;
    let frame = 0;
    let resizeObserver;
    let disposed = false;

    try {
        const THREE = await import("/static/js/vendor/three.module.js");
        if (!canvas.isConnected || !window.WebGLRenderingContext) throw new Error("WebGL unavailable");

        renderer = new THREE.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: false,
            depth: true,
            stencil: false,
            powerPreference: "low-power",
            premultipliedAlpha: true,
        });
        const graphicsQuality = window.KnowmeGraphicsQuality?.create(renderer, {
            onChange: (tier) => {
                if (ringTwo) ringTwo.visible = tier !== "low";
                if (starField) starField.visible = tier !== "low";
            }
        });
        if (!graphicsQuality) renderer.setPixelRatio(Math.min(1.25, window.devicePixelRatio || 1));
        renderer.setSize(68, 68, false);
        renderer.setClearColor(0x000000, 0);
        if ("outputColorSpace" in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;
        const initialQuality = graphicsQuality?.tier || "medium";

        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(34, 1, 0.1, 30);
        camera.position.set(0, 0, 3.1);

        scene.add(new THREE.AmbientLight(0x91baff, 1.25));
        const blueLight = new THREE.PointLight(0x4f91ff, 4.3, 8, 2);
        blueLight.position.set(-1.0, 1.1, 1.7);
        scene.add(blueLight);
        const redLight = new THREE.PointLight(0xff466e, 2.8, 7, 2);
        redLight.position.set(1.0, -0.7, 1.2);
        scene.add(redLight);

        const coreGroup = new THREE.Group();
        scene.add(coreGroup);
        const core = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.38, initialQuality === "high" ? 2 : initialQuality === "medium" ? 1 : 0),
            new THREE.MeshPhysicalMaterial({
                color: 0x7cbaff,
                emissive: 0x253e9c,
                emissiveIntensity: 0.75,
                metalness: 0.68,
                roughness: 0.24,
                clearcoat: 0.85,
                clearcoatRoughness: 0.22,
            })
        );
        coreGroup.add(core);
        const coreWire = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.405, 1),
            new THREE.MeshBasicMaterial({ color: 0x9ccfff, wireframe: true, transparent: true, opacity: 0.22 })
        );
        coreGroup.add(coreWire);

        const ringOne = new THREE.Mesh(
            new THREE.TorusGeometry(0.62, 0.018, initialQuality === "high" ? 6 : 4,
                initialQuality === "high" ? 52 : initialQuality === "medium" ? 36 : 24),
            new THREE.MeshBasicMaterial({ color: 0x64a9ff, transparent: true, opacity: 0.78 })
        );
        ringOne.rotation.set(0.92, 0.2, -0.32);
        coreGroup.add(ringOne);
        const ringTwo = new THREE.Mesh(
            new THREE.TorusGeometry(0.72, 0.009, initialQuality === "high" ? 5 : 3,
                initialQuality === "high" ? 52 : initialQuality === "medium" ? 36 : 24),
            new THREE.MeshBasicMaterial({ color: 0xf05c82, transparent: true, opacity: 0.70 })
        );
        ringTwo.visible = initialQuality !== "low";
        ringTwo.rotation.set(0.28, 1.0, 0.68);
        coreGroup.add(ringTwo);

        const nodes = [];
        const nodeGeometry = new THREE.SphereGeometry(0.038, 8, 6);
        const nodeMaterials = [
            new THREE.MeshBasicMaterial({ color: 0xf36b92 }),
            new THREE.MeshBasicMaterial({ color: 0x8ac4ff }),
            new THREE.MeshBasicMaterial({ color: 0xe3f4ff }),
        ];
        for (let index = 0; index < 7; index += 1) {
            const node = new THREE.Mesh(nodeGeometry, nodeMaterials[index % nodeMaterials.length]);
            const angle = (index / 7) * Math.PI * 2;
            node.userData.phase = angle;
            node.userData.radius = 0.70 + (index % 2) * 0.12;
            nodes.push(node);
            coreGroup.add(node);
        }

        const starCount = initialQuality === "high" ? 42 : initialQuality === "medium" ? 24 : 10;
        const starPositions = new Float32Array(starCount * 3);
        for (let index = 0; index < starCount; index += 1) {
            starPositions[index * 3] = (Math.random() - 0.5) * 2.6;
            starPositions[index * 3 + 1] = (Math.random() - 0.5) * 2.6;
            starPositions[index * 3 + 2] = (Math.random() - 0.5) * 0.8 - 0.3;
        }
        const starGeometry = new THREE.BufferGeometry();
        starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
        const starMaterial = new THREE.PointsMaterial({ size: 0.023, color: 0xbad9ff, transparent: true, opacity: 0.62, depthWrite: false });
        const starField = new THREE.Points(starGeometry, starMaterial);
        starField.visible = initialQuality !== "low";
        scene.add(starField);

        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        const cores = Number(navigator.hardwareConcurrency) || 0;
        const memory = Number(knowmeNavigator.deviceMemory) || 0;
        const lowPower = (cores > 0 && cores <= 2) || (memory > 0 && memory <= 2);
        let previous = 0;
        let lastRender = 0;
        let isPaused = document.hidden;

        const renderStatic = () => renderer.render(scene, camera);
        const animate = (now) => {
            frame = 0;
            if (disposed || isPaused || document.hidden || !canvas.isConnected) return;
            const frameInterval = graphicsQuality?.frameIntervalMs || 0;
            if (frameInterval && now - lastRender < frameInterval) {
                frame = window.requestAnimationFrame(animate);
                return;
            }
            const frameTime = previous ? now - previous : 1000 / 60;
            const delta = Math.min(frameTime / 1000, 0.05);
            previous = now;
            lastRender = now;
            const isOpen = button.getAttribute("aria-expanded") === "true";
            const speed = isOpen ? 0.92 : 0.34;
            coreGroup.rotation.y += delta * speed;
            coreGroup.rotation.x = Math.sin(now * 0.00045) * 0.12;
            ringOne.rotation.z += delta * speed * 0.68;
            ringTwo.rotation.x += delta * speed * 0.48;
            for (let index = 0; index < nodes.length; index += 1) {
                const node = nodes[index];
                const angle = node.userData.phase + now * 0.00036 * (index % 2 ? -1 : 1);
                const radius = node.userData.radius;
                node.position.set(Math.cos(angle) * radius, Math.sin(angle * 1.08) * radius * 0.72, Math.sin(angle * 2) * 0.15);
            }
            if (graphicsQuality) graphicsQuality.render(scene, camera, frameTime, now);
            else renderer.render(scene, camera);
            frame = window.requestAnimationFrame(animate);
        };

        const start = () => {
            if (disposed || reducedMotion || lowPower || document.hidden) {
                renderStatic();
                return;
            }
            if (!frame) frame = window.requestAnimationFrame(animate);
        };
        const stop = () => {
            isPaused = true;
            if (frame) window.cancelAnimationFrame(frame);
            frame = 0;
        };
        const visibilityHandler = () => {
            if (document.hidden) stop();
            else { isPaused = false; previous = 0; lastRender = 0; start(); }
        };
        document.addEventListener("visibilitychange", visibilityHandler);
        window.addEventListener("pagehide", () => {
            disposed = true;
            stop();
            document.removeEventListener("visibilitychange", visibilityHandler);
            resizeObserver?.disconnect();
            renderer?.dispose();
            core.geometry.dispose();
            core.material.dispose();
            coreWire.geometry.dispose();
            coreWire.material.dispose();
            ringOne.geometry.dispose(); ringOne.material.dispose();
            ringTwo.geometry.dispose(); ringTwo.material.dispose();
            nodeGeometry.dispose(); nodeMaterials.forEach((material) => material.dispose());
            starGeometry.dispose(); starMaterial.dispose();
        }, { once: true });

        if ("ResizeObserver" in window) {
            resizeObserver = new ResizeObserver(() => {
                if (!renderer) return;
                if (graphicsQuality) graphicsQuality.refreshResolution();
                else renderer.setSize(68, 68, false);
                renderer.render(scene, camera);
            });
            resizeObserver.observe(button);
        }
        if (reducedMotion || lowPower) renderStatic();
        else start();
    } catch (error) {
        button.classList.add("kn-agent-launcher-webgl-fallback");
        if (renderer) renderer.dispose();
        // The accessible three-line control and CSS glow remain functional.
        if (window.console?.debug) console.debug("KNOWME Agent orb fallback:", error?.message || "WebGL unavailable");
    }
}

/* Automatically refresh the owner's private workspace when an agent saves a draft. */
/* Auto-refresh the private owner workspace when an external AI saves a new draft. */
(() => {
    "use strict";

    const root = document.querySelector("[data-kn-workspace-poller]");
    const frame = document.getElementById("knWorkspacePreviewFrame");
    const empty = document.getElementById("knWorkspaceEmpty");
    const revisionLabel = document.getElementById("knWorkspaceLiveLabel");
    const savedAtLabel = document.getElementById("knWorkspaceUpdatedAt");
    if (!root || !frame || !empty) return;

    const latestUrl = root.dataset.latestUrl;
    let currentRevision = Number(root.dataset.currentRevision || 0);
    let timer = 0;
    let checking = false;
    let stopped = false;

    const schedule = (delay = 5000) => {
        window.clearTimeout(timer);
        if (!stopped && !document.hidden) timer = window.setTimeout(checkLatest, delay);
    };

    async function checkLatest() {
        if (stopped || checking || document.hidden) {
            schedule();
            return;
        }
        checking = true;
        try {
            const response = await fetch(latestUrl, {
                method: "GET",
                credentials: "same-origin",
                cache: "no-store",
                headers: { "Accept": "application/json" }
            });
            if (response.status === 401 || response.status === 403) {
                stopped = true;
                return;
            }
            if (response.redirected || !response.ok) {
                if (response.redirected || response.status === 401 || response.status === 403) stopped = true;
                throw new Error("Workspace status is temporarily unavailable");
            }
            const contentType = response.headers.get("content-type") || "";
            if (!contentType.includes("application/json")) throw new Error("Workspace status returned an unexpected response");
            const data = await response.json();
            const nextRevision = Number(data.revision || 0);
            if (data.has_draft && nextRevision > currentRevision && typeof data.preview_url === "string") {
                currentRevision = nextRevision;
                root.dataset.currentRevision = String(nextRevision);
                frame.src = data.preview_url;
                frame.dataset.revision = String(nextRevision);
                frame.hidden = false;
                empty.hidden = true;
                if (revisionLabel) revisionLabel.textContent = `LIVE DRAFT PREVIEW · REVISION ${nextRevision}`;
                if (savedAtLabel) savedAtLabel.textContent = data.created_at ? `Last saved ${data.created_at}` : "A new draft is ready";
            }
        } catch (_error) {
            // A transient network issue should not interrupt the displayed draft.
        } finally {
            checking = false;
            schedule();
        }
    }

    document.addEventListener("visibilitychange", () => {
        if (document.hidden) window.clearTimeout(timer);
        else schedule(300);
    });
    window.addEventListener("pagehide", () => {
        stopped = true;
        window.clearTimeout(timer);
    }, { once: true });

    schedule(1200);
})();

/* Approved GLB preview renderer, loaded only when a draft contains 3D placeholders. */
(() => {
    "use strict";
    const entries = Array.from(document.querySelectorAll("[data-knowme-3d-asset]"));
    if (!entries.length) return;
    Promise.all([
        import("/static/js/vendor/three.module.js"),
        import("/static/js/vendor/GLTFLoader.js")
    ]).then(([THREE, gltfModule]) => {
        const { GLTFLoader } = gltfModule;
let assetMap = {};
    try {
        assetMap = JSON.parse(document.body.dataset.kn3dAssets || "{}");
    } catch (_error) {
        assetMap = {};
    }

    const loader = new GLTFLoader();

    const showFallback = (container, message) => {
        const note = document.createElement("span");
        note.className = "kn-3d-fallback";
        note.textContent = message;
        container.appendChild(note);
    };

    const mount = (container) => {
        if (container.dataset.kn3dMounted === "true") return;
        container.dataset.kn3dMounted = "true";
        const assetId = String(container.dataset.knowme3dAsset || "").trim();
        const modelUrl = assetMap[assetId];
        const localModelUrl = /^\/static\/models\/[A-Za-z0-9_.-]+\.glb$/.test(modelUrl || "");
        const importedModelUrl = /^\/integrations\/preview-assets\/[A-Za-z0-9_.-]+\/[0-9]+\/sketchfab-[a-f0-9]{32}\/[A-Za-z0-9_./-]+$/.test(modelUrl || "")
            && !String(modelUrl).split("/").includes("..");
        if (!modelUrl || (!localModelUrl && !importedModelUrl)) {
            showFallback(container, "This 3D model has not been attached to this project.");
            return;
        }

        const width = Math.max(240, container.clientWidth || 640);
        const height = Math.max(180, container.clientHeight || width * 0.56);
        const scene = new THREE.Scene();
        const camera = new THREE.PerspectiveCamera(38, width / height, 0.01, 100000);
        let renderer;
        try {
            renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true, powerPreference: "low-power" });
        } catch (_error) {
            showFallback(container, "This device could not start a WebGL 3D preview.");
            return;
        }
        const graphicsQuality = window.KnowmeGraphicsQuality?.create(renderer);
        if (!graphicsQuality) renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.25));
        renderer.setSize(width, height, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        container.appendChild(renderer.domElement);
        graphicsQuality?.refreshResolution();

        scene.add(new THREE.HemisphereLight(0xc7dcff, 0x18243c, 2.0));
        const key = new THREE.DirectionalLight(0xffffff, 2.1);
        key.position.set(4, 7, 8);
        scene.add(key);
        const rim = new THREE.PointLight(0x75aaff, 1.6, 100);
        rim.position.set(-5, 2, -4);
        scene.add(rim);

        let modelRoot = null;
        let animationFrame = 0;
        let lastFrame = 0;
        let disposed = false;
        let inViewport = !("IntersectionObserver" in window);
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        const disposeModelResources = (rootObject) => {
            if (!rootObject?.traverse) return;
            const geometries = new Set();
            const materials = new Set();
            const textures = new Set();
            rootObject.traverse((object) => {
                if (object.geometry) geometries.add(object.geometry);
                const list = Array.isArray(object.material) ? object.material : [object.material];
                list.filter(Boolean).forEach((material) => {
                    materials.add(material);
                    Object.values(material).forEach((value) => { if (value?.isTexture) textures.add(value); });
                });
            });
            geometries.forEach((geometry) => geometry.dispose());
            materials.forEach((material) => material.dispose?.());
            textures.forEach((texture) => texture.dispose());
        };
        const resize = () => {
            if (disposed) return;
            const w = Math.max(1, container.clientWidth);
            const h = Math.max(1, container.clientHeight || w * 0.56);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            if (graphicsQuality) graphicsQuality.refreshResolution();
            else renderer.setSize(w, h, false);
        };
        const stop = () => {
            if (animationFrame) cancelAnimationFrame(animationFrame);
            animationFrame = 0;
            lastFrame = 0;
        };
        const render = (time) => {
            animationFrame = 0;
            if (disposed || document.hidden || !inViewport || !container.isConnected) return;
            const frameInterval = graphicsQuality?.frameIntervalMs || 0;
            if (frameInterval && lastFrame && time - lastFrame < frameInterval) {
                animationFrame = requestAnimationFrame(render);
                return;
            }
            const frameTime = lastFrame ? time - lastFrame : 1000 / 60;
            const delta = Math.min(frameTime / 1000, 0.05);
            lastFrame = time;
            if (!reducedMotion && modelRoot) modelRoot.rotation.y += delta * 0.056;
            if (graphicsQuality) graphicsQuality.render(scene, camera, frameTime, time);
            else renderer.render(scene, camera);
            if (!reducedMotion) animationFrame = requestAnimationFrame(render);
        };
        const start = () => {
            if (disposed || document.hidden || !inViewport) return;
            if (!reducedMotion && !animationFrame) animationFrame = requestAnimationFrame(render);
            else if (reducedMotion) render(0);
        };
        const dispose = () => {
            if (disposed) return;
            disposed = true;
            stop();
            visibilityObserver?.disconnect();
            resizeObserver?.disconnect();
            document.removeEventListener("visibilitychange", onPageVisibility);
            window.removeEventListener("pagehide", dispose);
            container.removeEventListener("kn-3d-dispose", dispose);
            if (!resizeObserver) window.removeEventListener("resize", resize);
            disposeModelResources(modelRoot);
            renderer.dispose();
            renderer.domElement.remove();
        };
        const onPageVisibility = () => document.hidden ? stop() : start();
        const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
        resizeObserver?.observe(container);
        if (!resizeObserver) window.addEventListener("resize", resize, { passive: true });
        const visibilityObserver = "IntersectionObserver" in window
            ? new IntersectionObserver((records) => {
                inViewport = Boolean(records[0]?.isIntersecting);
                if (inViewport) start();
                else stop();
            }, { rootMargin: "100px", threshold: 0.01 })
            : null;
        visibilityObserver?.observe(container);
        document.addEventListener("visibilitychange", onPageVisibility);
        window.addEventListener("pagehide", dispose, { once: true });
        container.addEventListener("kn-3d-dispose", dispose, { once: true });
        resize();

        loader.load(modelUrl, (gltf) => {
            if (disposed) {
                disposeModelResources(gltf.scene);
                return;
            }
            modelRoot = gltf.scene;
            const bounds = new THREE.Box3().setFromObject(modelRoot);
            const center = bounds.getCenter(new THREE.Vector3());
            const size = bounds.getSize(new THREE.Vector3());
            const maxSize = Math.max(size.x, size.y, size.z, 0.01);
            modelRoot.position.sub(center);
            modelRoot.scale.setScalar(3.2 / maxSize);
            scene.add(modelRoot);
            camera.position.set(0, 0.28, 5.6);
            camera.lookAt(0, 0, 0);
            if (reducedMotion) render(0);
            else start();
        }, undefined, () => {
            if (disposed) return;
            dispose();
            showFallback(container, "The approved 3D model could not be loaded.");
        });
    };

    if ("IntersectionObserver" in window) {
        const observer = new IntersectionObserver((records) => {
            records.forEach((record) => {
                if (record.isIntersecting) {
                    observer.unobserve(record.target);
                    mount(record.target);
                }
            });
        }, { rootMargin: "160px" });
        entries.forEach((entry) => observer.observe(entry));
    } else {
        entries.forEach(mount);
    }

    }).catch(() => {
        entries.forEach((container) => {
            const note = document.createElement("span");
            note.className = "kn-3d-fallback";
            note.textContent = "The 3D preview could not be initialized on this device.";
            container.appendChild(note);
        });
    });
})();

function initAgentManagerWizard() {
    const dialog = document.querySelector("[data-agent-wizard]");
    if (!dialog || dialog.dataset.wired === "true") return;
    dialog.dataset.wired = "true";
    const pages = [...dialog.querySelectorAll("[data-agent-wizard-page]")];
    const stepLabels = [...dialog.querySelectorAll("[data-wizard-step-label]")];
    const summary = dialog.querySelector("[data-agent-wizard-summary]");
    const back = dialog.querySelector("[data-agent-wizard-back]");
    const next = dialog.querySelector("[data-agent-wizard-next]");
    const finish = dialog.querySelector("[data-agent-wizard-finish]");
    const status = dialog.querySelector("[data-agent-wizard-status]");
    // Keep the legacy `cursor` key stable so existing provider records remain compatible.
    const nameByProvider = { chatgpt: "ChatGPT / OpenAI", claude: "Claude / Anthropic", cursor: "Grok Build", codex: "Codex", other: "Other MCP client" };
    const guideByProvider = { chatgpt: "chatgpt", claude: "claude", cursor: "cursor", codex: "codex", other: "other" };
    let stage = "type";
    let provider = "";
    let checkController = null;
    const language = () => String(activeSiteLanguage || document.documentElement.lang || "en").slice(0, 2).toLowerCase();
    const t = (key) => getTranslation(language(), `aiConnections.agentManager.${key}`) || getTranslation("en", `aiConnections.agentManager.${key}`) || key;
    const show = (nextStage) => {
        stage = nextStage;
        pages.forEach((page) => { page.hidden = page.dataset.agentWizardPage !== stage; });
        stepLabels.forEach((item) => {
            if (item.dataset.wizardStepLabel === ({ type: 1, provider: 2, setup: 3, review: 4 }[stage] + "")) item.setAttribute("aria-current", "step");
            else item.removeAttribute("aria-current");
        });
        back.hidden = stage === "type";
        next.hidden = stage === "review";
        finish.hidden = stage !== "review";
        if (summary) summary.textContent = stage === "type" ? t("wizardChoose") : provider ? `${nameByProvider[provider]} · ${t("wizardNoExternalInstall")}` : t("wizardChoose");
        if (stage === "review" && status) status.textContent = t("wizardCompleteHint");
    };
    const setProvider = (value) => {
        if (!Object.prototype.hasOwnProperty.call(nameByProvider, value)) return;
        provider = value;
        dialog.querySelectorAll("[data-agent-provider-select]").forEach((button) => button.setAttribute("aria-pressed", String(button.dataset.agentProviderSelect === provider)));
        dialog.querySelectorAll("[data-agent-provider-guide]").forEach((guide) => { guide.hidden = guide.dataset.agentProviderGuide !== guideByProvider[provider]; });
        const name = dialog.querySelector("[data-agent-wizard-provider-name]");
        const mark = dialog.querySelector("[data-agent-wizard-mark]");
        if (name) name.textContent = nameByProvider[provider];
        if (mark) {
            if (provider === "cursor") {
                mark.innerHTML = '<svg viewBox="0 0 466.73 532.09" width="22" height="24" xmlns="http://www.w3.org/2000/svg" focusable="false" aria-hidden="true"><path fill="#F7FBFF" d="M457.43,125.94L244.42,2.96c-6.84-3.95-15.28-3.95-22.12,0L9.3,125.94c-5.75,3.32-9.3,9.46-9.3,16.11v247.99c0,6.65,3.55,12.79,9.3,16.11l213.01,122.98c6.84,3.95,15.28,3.95,22.12,0l213.01-122.98c5.75-3.32,9.3-9.46,9.3-16.11v-247.99c0-6.65-3.55-12.79-9.3-16.11h-.01ZM444.05,151.99l-205.63,356.16c-1.39,2.4-5.06,1.42-5.06-1.36v-233.21c0-4.66-2.49-8.97-6.53-11.31L24.87,145.67c-2.4-1.39-1.42-5.06,1.36-5.06h411.26c5.84,0,9.49,6.33,6.57,11.39h-.01Z"/></svg>';
            } else {
                mark.textContent = provider === "chatgpt" ? "GPT" : provider === "claude" ? "C" : provider.toUpperCase();
            }
        }
        // The legacy provider key `cursor` is retained for saved provider/status compatibility.
        // Grok Build currently documents manual MCP setup through Customize > MCPs or mcp.json;
        // do not construct the former vendor install-mcp deep link.
        const grokBuildGuide = dialog.querySelector("[data-agent-grok-build-guide]");
        if (grokBuildGuide) {
            grokBuildGuide.hidden = provider !== "cursor" || dialog.dataset.endpointConfigured !== "true";
            if (grokBuildGuide.hidden) {
                grokBuildGuide.removeAttribute("href");
            } else {
                grokBuildGuide.href = "https://docs.grok.com/build/agents-window/mcp";
            }
        }
        if (status) status.textContent = t("wizardNoExternalInstall");
        show("setup");
    };
    const open = () => {
        provider = "";
        if (status) status.textContent = "";
        show("type");
        dialog.showModal();
    };
    document.querySelectorAll("[data-agent-add-open]").forEach((button) => button.addEventListener("click", open));
    dialog.querySelectorAll("[data-agent-wizard-close], [data-agent-wizard-finish]").forEach((button) => button.addEventListener("click", () => dialog.close()));
    dialog.querySelector("[data-agent-wizard-internal]")?.addEventListener("click", () => {
        const form = document.querySelector('form[action*="internal_agents_create"]');
        if (!form) {
            if (summary) summary.textContent = t("internalLoginRequired");
            return;
        }
        dialog.close();
        const name = form?.querySelector('[name="name"]');
        form?.scrollIntoView({ behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth", block: "start" });
        window.setTimeout(() => name?.focus({ preventScroll: true }), 120);
    });
    dialog.querySelector("[data-agent-wizard-external]")?.addEventListener("click", () => show("provider"));
    dialog.querySelectorAll("[data-agent-provider-select]").forEach((button) => button.addEventListener("click", () => setProvider(button.dataset.agentProviderSelect)));
    back?.addEventListener("click", () => show(stage === "review" ? "setup" : stage === "setup" ? "provider" : "type"));
    next?.addEventListener("click", () => {
        if (stage === "provider") {
            if (summary) summary.textContent = t("wizardSelectProvider");
            return;
        }
        if (stage === "setup") show("review");
    });
    dialog.addEventListener("close", () => { checkController?.abort(); checkController = null; });
    dialog.querySelector("[data-agent-server-check]")?.addEventListener("click", async (event) => {
        const button = event.currentTarget;
        const serverState = dialog.querySelector("[data-agent-server-state]");
        const endpointConfigured = dialog.dataset.endpointConfigured === "true";
        const endpoint = dialog.dataset.mcpUrl || "";
        if (!endpointConfigured || !endpoint) {
            if (serverState) serverState.textContent = t("endpointNotConfigured");
            return;
        }
        try {
            const url = new URL(endpoint);
            const local = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
            if ((url.protocol !== "https:" && !(local && url.protocol === "http:")) || url.username || url.password || url.search || url.hash || url.pathname !== "/mcp") throw new Error("Invalid configured MCP endpoint");
            checkController?.abort();
            checkController = new AbortController();
            const timer = window.setTimeout(() => checkController?.abort(), 4500);
            if (serverState) serverState.textContent = t("serverChecking");
            button.disabled = true;
            const response = await fetch(new URL("/health", url.origin), { method: "GET", mode: "cors", credentials: "omit", redirect: "error", cache: "no-store", headers: { Accept: "application/json" }, signal: checkController.signal });
            window.clearTimeout(timer);
            const payload = response.ok ? await response.json() : null;
            if (!payload || payload.service !== "knowme-mcp" || payload.status !== "ok") throw new Error("Health check did not match the KNOWME MCP service");
            if (serverState) serverState.textContent = t("serverAvailable");
        } catch {
            if (serverState) serverState.textContent = t("serverUnavailable");
        } finally {
            button.disabled = false;
            checkController = null;
        }
    });
    show("type");
    if (new URLSearchParams(window.location.search).get("add_agent") === "1") {
        window.history.replaceState(null, "", `${window.location.pathname}${window.location.hash}`);
        window.setTimeout(open, 0);
    }
}

function initAgentConnectionStatusPolling() {
    const hub = document.querySelector("[data-agent-hub]");
    if (!hub || hub.dataset.statusPolling === "true") return;
    hub.dataset.statusPolling = "true";
    let timer = 0;
    let inFlight = false;
    const setStatusText = (element, value) => {
        element.dataset.providerCurrent = value;
        element.dataset.i18n = `aiConnections.agentManager.statuses.${value}`;
        const label = getTranslation(activeSiteLanguage, element.dataset.i18n) || getTranslation("en", element.dataset.i18n);
        if (typeof label === "string") element.textContent = label;
    };
    const update = async () => {
        if (inFlight || document.hidden || !hub.isConnected) return;
        inFlight = true;
        try {
            const response = await fetch("/integrations/api/agents/connections/status", { credentials: "same-origin", cache: "no-store", headers: { Accept: "application/json" } });
            if (!response.ok) return;
            const data = await response.json();
            if (!data || typeof data.providers !== "object") return;
            const states = { internal: data.internal === "connected" ? "connected" : "disconnected", ...data.providers };
            hub.dataset.agentStates = JSON.stringify(states);
            const priority = ["connection_error", "connected", "authorized", "revoked", "not_configured", "disconnected"];
            hub.dataset.agentState = priority.find((state) => Object.values(states).includes(state)) || "disconnected";
            document.querySelectorAll("[data-provider-key]").forEach((element) => {
                const status = data.providers[element.dataset.providerKey];
                if (status) setStatusText(element, status);
            });
            hub.dispatchEvent(new CustomEvent("knowme-agent-status", { detail: states }));
        } catch { /* Auth or network failures leave the server-rendered status intact. */ }
        finally { inFlight = false; }
    };
    const start = () => { if (!timer && !document.hidden) { update(); timer = window.setInterval(update, 30000); } };
    const stop = () => { if (timer) window.clearInterval(timer); timer = 0; };
    document.addEventListener("visibilitychange", () => document.hidden ? stop() : start());
    start();
}

function initAgentManagerHub() {
    const container = document.querySelector("[data-agent-hub]");
    const canvas = container?.querySelector("canvas");
    if (!container || !canvas || container.dataset.sceneStarted === "true") return;

    const mobile = Boolean(window.matchMedia?.("(max-width: 700px)").matches || window.matchMedia?.("(pointer: coarse)").matches);
    const reducedMotion = Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
    const cores = Number(navigator.hardwareConcurrency) || 0;
    const memory = Number(knowmeNavigator.deviceMemory) || 0;
    const lowPower = (cores > 0 && cores <= 4) || (memory > 0 && memory <= 4);
    const fallback = () => container.classList.add("kn-agent-hub-static");
    let observer;
    let resizeObserver;
    let scene;
    let renderer;
    let graphicsQuality;
    let threeModule;
    let camera;
    let root;
    let core;
    let wireCore;
    let coreGeometry;
    let geometryTier = "";
    let coreMaterial;
    let keyLight;
    let observed = false;
    let running = false;
    let disposed = false;
    let frame = 0;
    let lastRender = 0;
    let previousTime = 0;
    let agentStates = {};
    let nodes = [];
    let pulses = [];
    let links = [];
    let materials = {};
    let basePositions;
    let localAim;
    let localCurrent;
    let deformAmount = 0;
    let deformTarget = 0;
    let pointerX = 0;
    let pointerY = 0;
    let pointerTargetX = 0;
    let pointerTargetY = 0;
    let pointerDirty = false;
    const nodeDefs = [
        ["internal", 0],
        ["chatgpt", 1],
        ["claude", 2],
        ["cursor", 3],
        ["codex", 4],
        ["other", 5]
    ];
    const colors = {
        connected: 0x5ad4ae,
        authorized: 0xf0bd68,
        connection_error: 0xf27d91,
        revoked: 0xb97587,
        disconnected: 0x7d91aa,
        not_configured: 0x64758b
    };
    const parseStates = () => {
        try {
            const value = JSON.parse(container.dataset.agentStates || "{}");
            return value && typeof value === "object" && !Array.isArray(value) ? value : {};
        } catch {
            return {};
        }
    };
    const normalizeState = (state) => Object.prototype.hasOwnProperty.call(colors, state) ? state : "disconnected";
    const applyHubQuality = (tier) => {
        const isLow = tier === "low";
        if (keyLight) keyLight.intensity = isLow ? 1.05 : tier === "medium" ? 1.35 : 1.7;
        if (coreMaterial) coreMaterial.roughness = isLow ? 0.48 : tier === "medium" ? 0.39 : 0.32;
        if (core && geometryTier && geometryTier !== tier) {
            const detail = tier === "high" ? 2 : tier === "medium" ? 1 : 0;
            const oldCoreGeometry = coreGeometry;
            coreGeometry = new threeModule.IcosahedronGeometry(0.39, detail);
            core.geometry = coreGeometry;
            oldCoreGeometry?.dispose();
            if (wireCore) {
                const oldWireGeometry = wireCore.geometry;
                wireCore.geometry = new threeModule.IcosahedronGeometry(0.425, Math.max(0, detail - 1));
                oldWireGeometry.dispose();
            }
            basePositions = new Float32Array(coreGeometry.attributes.position.array);
            deformAmount = 0;
            deformTarget = 0;
            geometryTier = tier;
        }
        pulses.forEach((pulse, index) => {
            const state = normalizeState(agentStates[nodeDefs[index][0]]);
            pulse.visible = !isLow && !reducedMotion && (state === "connected" || state === "authorized");
        });
    };
    const setHubState = () => {
        const values = Object.values(agentStates).map(normalizeState);
        container.dataset.agentState = values.includes("connection_error") ? "connection_error"
            : values.includes("connected") ? "connected"
            : values.includes("authorized") ? "authorized"
            : values.includes("revoked") ? "revoked" : "disconnected";
    };
    const showFallback = (error) => {
        fallback();
        if (scene) {
            const geometries = new Set();
            const sceneMaterials = new Set();
            scene.traverse((object) => {
                if (object.geometry) geometries.add(object.geometry);
                if (object.material) sceneMaterials.add(object.material);
            });
            geometries.forEach((geometry) => geometry.dispose());
            sceneMaterials.forEach((material) => material.dispose?.());
        }
        renderer?.dispose();
        renderer?.forceContextLoss?.();
        renderer = null;
        if (window.console?.debug) console.debug("KNOWME Agent Manager 3D fallback:", error?.message || "WebGL unavailable");
    };
    const mount = async () => {
        if (container.dataset.sceneStarted === "true" || disposed) return;
        container.dataset.sceneStarted = "true";
        try {
            if (!window.WebGLRenderingContext) throw new Error("WebGL unavailable");
            const THREE = threeModule = await import("/static/js/vendor/three.module.js");
            if (disposed || !canvas.isConnected) return;
            renderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: !mobile && !lowPower,
                depth: true,
                stencil: false,
                powerPreference: "low-power"
            });
            graphicsQuality = window.KnowmeGraphicsQuality?.create(renderer, {
                onChange: (tier) => {
                    applyHubQuality(tier);
                    if (observed) start();
                }
            });
            if (!graphicsQuality) renderer.setPixelRatio(Math.min(mobile ? 1.25 : 1.5, window.devicePixelRatio || 1));
            renderer.setClearColor(0x000000, 0);
            scene = new THREE.Scene();
            camera = new THREE.PerspectiveCamera(34, 1, 0.1, 10);
            camera.position.set(0, 0, 3.8);
            scene.add(new THREE.AmbientLight(0x9dc6ff, 1.45));
            keyLight = new THREE.PointLight(0x65b8ff, 1.7, 7);
            keyLight.position.set(-1.1, 1.2, 1.8);
            scene.add(keyLight);
            const rimLight = new THREE.PointLight(0x9268ff, 0.65, 6);
            rimLight.position.set(1.2, -0.8, -0.3);
            scene.add(rimLight);

            root = new THREE.Group();
            scene.add(root);
            const qualityTier = graphicsQuality?.tier || (mobile || lowPower ? "medium" : "high");
            const detail = qualityTier === "high" ? 2 : qualityTier === "medium" ? 1 : 0;
            coreGeometry = new THREE.IcosahedronGeometry(0.39, detail);
            geometryTier = qualityTier;
            basePositions = new Float32Array(coreGeometry.attributes.position.array);
            coreMaterial = new THREE.MeshStandardMaterial({
                color: 0x72baff,
                emissive: 0x183c75,
                emissiveIntensity: 0.72,
                metalness: 0.48,
                roughness: 0.32
            });
            core = new THREE.Mesh(coreGeometry, coreMaterial);
            root.add(core);
            const wireGeometry = new THREE.IcosahedronGeometry(0.425, Math.max(0, detail - 1));
            const wireMaterial = new THREE.MeshBasicMaterial({
                color: 0xbde1ff,
                wireframe: true,
                transparent: true,
                opacity: 0.13
            });
            wireCore = new THREE.Mesh(wireGeometry, wireMaterial);
            root.add(wireCore);

            const nodeGeometry = new THREE.SphereGeometry(qualityTier === "low" ? 0.041 : mobile ? 0.041 : 0.047,
                qualityTier === "high" && !mobile ? 9 : 7, qualityTier === "high" && !mobile ? 7 : 5);
            const pulseGeometry = new THREE.SphereGeometry(mobile ? 0.014 : 0.018, qualityTier === "high" ? 6 : 5, 5);
            Object.keys(colors).forEach((name) => {
                materials[name] = {
                    node: new THREE.MeshBasicMaterial({ color: colors[name] }),
                    link: new THREE.LineBasicMaterial({ color: colors[name], transparent: true, opacity: 0.24 }),
                    pulse: new THREE.MeshBasicMaterial({ color: colors[name] })
                };
            });
            nodes = [];
            pulses = [];
            links = [];
            nodeDefs.forEach(([name, index]) => {
                const node = new THREE.Mesh(nodeGeometry, materials.disconnected.node);
                node.userData.name = name;
                node.userData.angle = (index / nodeDefs.length) * Math.PI * 2 - Math.PI / 2;
                nodes.push(node);
                root.add(node);

                const pulse = new THREE.Mesh(pulseGeometry, materials.disconnected.pulse);
                pulse.userData.name = name;
                pulse.visible = false;
                pulses.push(pulse);
                root.add(pulse);

                const geometry = new THREE.BufferGeometry();
                geometry.setAttribute("position", new THREE.BufferAttribute(new Float32Array(6), 3));
                const line = new THREE.Line(geometry, materials.disconnected.link);
                line.frustumCulled = false;
                links.push(line);
                root.add(line);
            });

            localAim = new THREE.Vector3(0, 0, 0.38);
            localCurrent = new THREE.Vector3(0, 0, 0.38);
            const pointer = new THREE.Vector2();
            const raycaster = new THREE.Raycaster();
            const keyTarget = new THREE.Vector3();
            const updateSize = () => {
                if (disposed || !renderer || !camera) return;
                const width = Math.max(1, container.clientWidth || 112);
                const height = Math.max(1, container.clientHeight || 112);
                camera.aspect = width / height;
                camera.updateProjectionMatrix();
                if (graphicsQuality) graphicsQuality.refreshResolution();
                else renderer.setSize(width, height, false);
                if (observed && !document.hidden) renderer.render(scene, camera);
            };
            const updateNodeStates = () => {
                setHubState();
                nodes.forEach((node, index) => {
                    const state = normalizeState(agentStates[nodeDefs[index][0]]);
                    node.material = materials[state].node;
                    links[index].material = materials[state].link;
                    pulses[index].material = materials[state].pulse;
                    pulses[index].visible = (state === "connected" || state === "authorized")
                        && !reducedMotion && graphicsQuality?.tier !== "low";
                    node.scale.setScalar(state === "connection_error" ? 1.2 : state === "connected" ? 1.12 : 1);
                });
                if (coreMaterial) coreMaterial.emissive.setHex(agentStates.internal === "connected" ? 0x164c55 : 0x183c75);
                updateSize();
                start();
            };
            const onPointerMove = (event) => {
                if (reducedMotion || disposed) return;
                const rect = canvas.getBoundingClientRect();
                if (rect.width < 1 || rect.height < 1) return;
                pointer.x = ((event.clientX - rect.left) / rect.width) * 2 - 1;
                pointer.y = -((event.clientY - rect.top) / rect.height) * 2 + 1;
                pointerTargetX = Math.max(-1, Math.min(1, pointer.x));
                pointerTargetY = Math.max(-1, Math.min(1, pointer.y));
                pointerDirty = true;
                start();
            };
            const onPointerLeave = () => {
                pointerTargetX = 0;
                pointerTargetY = 0;
                pointerDirty = false;
                deformTarget = 0;
                start();
            };
            canvas.addEventListener("pointermove", onPointerMove, { passive: true });
            canvas.addEventListener("pointerdown", onPointerMove, { passive: true });
            canvas.addEventListener("pointerleave", onPointerLeave, { passive: true });
            canvas.addEventListener("pointercancel", onPointerLeave, { passive: true });

            const applyDeformation = (delta) => {
                const ease = 1 - Math.exp(-delta * 9);
                deformAmount += (deformTarget - deformAmount) * ease;
                localCurrent.lerp(localAim, ease);
                const attribute = coreGeometry.attributes.position;
                const positions = attribute.array;
                if (deformTarget === 0 && deformAmount <= 0.003) {
                    if (deformAmount !== 0) {
                        deformAmount = 0;
                        positions.set(basePositions);
                        attribute.needsUpdate = true;
                        coreGeometry.computeVertexNormals();
                    }
                    return;
                }
                const radius = 0.28;
                const maxOffset = 0.022;
                for (let i = 0; i < basePositions.length; i += 3) {
                    const x = basePositions[i];
                    const y = basePositions[i + 1];
                    const z = basePositions[i + 2];
                    const dx = x - localCurrent.x;
                    const dy = y - localCurrent.y;
                    const dz = z - localCurrent.z;
                    const distance = Math.sqrt(dx * dx + dy * dy + dz * dz);
                    const influence = Math.max(0, 1 - distance / radius);
                    const falloff = influence * influence * (3 - 2 * influence);
                    const amount = maxOffset * falloff * deformAmount;
                    const length = Math.max(0.001, Math.sqrt(x * x + y * y + z * z));
                    positions[i] = x + (x / length) * amount;
                    positions[i + 1] = y + (y / length) * amount;
                    positions[i + 2] = z + (z / length) * amount;
                }
                attribute.needsUpdate = true;
                if (deformAmount > 0.002) coreGeometry.computeVertexNormals();
            };
            const activeAgents = () => {
                for (const key of nodeDefs) {
                    const state = agentStates[key[0]];
                    if (state === "connected" || state === "authorized") return true;
                }
                return false;
            };
            const needsAnimation = () => activeAgents()
                || deformAmount > 0.003
                || Math.abs(pointerX - pointerTargetX) > 0.004
                || Math.abs(pointerY - pointerTargetY) > 0.004;
            const stop = () => {
                running = false;
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
            };
            const start = () => {
                if (!renderer || disposed || document.hidden || !observed || reducedMotion || running) {
                    if (renderer && !document.hidden && observed && reducedMotion) renderer.render(scene, camera);
                    return;
                }
                running = true;
                previousTime = 0;
                const animate = (now) => {
                    frame = 0;
                    if (!running || disposed || document.hidden || !observed) return;
                    const frameInterval = graphicsQuality?.frameIntervalMs || 0;
                    if (frameInterval && now - lastRender < frameInterval) {
                        frame = requestAnimationFrame(animate);
                        return;
                    }
                    const frameTime = previousTime ? now - previousTime : 1000 / 60;
                    const delta = Math.min(frameTime / 1000, 0.08);
                    previousTime = now;
                    lastRender = now;
                    const easing = 1 - Math.exp(-delta * 5);
                    pointerX += (pointerTargetX - pointerX) * easing;
                    pointerY += (pointerTargetY - pointerY) * easing;
                    root.rotation.y = pointerX * 0.11;
                    root.rotation.x = -pointerY * 0.08;
                    core.rotation.y += delta * (activeAgents() ? 0.18 : 0);
                    keyTarget.set(-1.1 + pointerX * 0.5, 1.2 + pointerY * 0.45, 1.8);
                    keyLight.position.lerp(keyTarget, easing);
                    if (pointerDirty) {
                        pointerDirty = false;
                        raycaster.setFromCamera(pointer, camera);
                        const hit = raycaster.intersectObject(core, false)[0];
                        if (hit) {
                            localAim.copy(hit.point);
                            core.worldToLocal(localAim);
                            deformTarget = 1;
                        } else deformTarget = 0;
                    }
                    applyDeformation(delta);
                    for (let index = 0; index < nodes.length; index += 1) {
                        const node = nodes[index];
                        const state = normalizeState(agentStates[nodeDefs[index][0]]);
                        const timeOffset = state === "connected" ? now * 0.00006 : state === "authorized" ? now * 0.000025 : 0;
                        const angle = node.userData.angle + timeOffset;
                        const x = Math.cos(angle) * 0.79;
                        const y = Math.sin(angle * 1.12) * 0.62;
                        const z = Math.sin(angle) * 0.07;
                        node.position.set(x, y, z);
                        const position = links[index].geometry.attributes.position;
                        position.setXYZ(0, 0, 0, 0);
                        position.setXYZ(1, x, y, z);
                        position.needsUpdate = true;
                        if (pulses[index].visible) {
                            const speed = state === "connected" ? 0.00022 : 0.0001;
                            const phase = (now * speed + index * 0.19) % 1;
                            pulses[index].position.set(x * phase, y * phase, z * phase);
                        }
                    }
                    if (graphicsQuality) graphicsQuality.render(scene, camera, frameTime, now);
                    else renderer.render(scene, camera);
                    if (needsAnimation()) frame = requestAnimationFrame(animate);
                    else stop();
                };
                frame = requestAnimationFrame(animate);
            };
            const onVisibility = () => {
                if (document.hidden) stop();
                else start();
            };
            const onStatus = (event) => {
                if (!event.detail || typeof event.detail !== "object" || Array.isArray(event.detail)) return;
                agentStates = event.detail;
                updateNodeStates();
            };
            container.addEventListener("knowme-agent-status", onStatus);
            document.addEventListener("visibilitychange", onVisibility);
            if ("ResizeObserver" in window) {
                resizeObserver = new ResizeObserver(updateSize);
                resizeObserver.observe(container);
            } else {
                window.addEventListener("resize", updateSize, { passive: true });
            }
            const cleanup = () => {
                if (disposed) return;
                disposed = true;
                stop();
                observer?.disconnect();
                resizeObserver?.disconnect();
                document.removeEventListener("visibilitychange", onVisibility);
                window.removeEventListener("resize", updateSize);
                container.removeEventListener("knowme-agent-status", onStatus);
                canvas.removeEventListener("pointermove", onPointerMove);
                canvas.removeEventListener("pointerdown", onPointerMove);
                canvas.removeEventListener("pointerleave", onPointerLeave);
                canvas.removeEventListener("pointercancel", onPointerLeave);
                const geometries = new Set();
                const sceneMaterials = new Set();
                scene?.traverse((object) => {
                    if (object.geometry) geometries.add(object.geometry);
                    if (object.material) sceneMaterials.add(object.material);
                });
                geometries.forEach((geometry) => geometry.dispose());
                sceneMaterials.forEach((material) => material.dispose?.());
                renderer?.dispose();
                renderer?.forceContextLoss?.();
                renderer = null;
            };
            container.addEventListener("kn-agent-hub-dispose", cleanup, { once: true });
            window.addEventListener("pagehide", cleanup, { once: true });
            agentStates = parseStates();
            updateNodeStates();
            applyHubQuality(graphicsQuality?.tier || (mobile || lowPower ? "medium" : "high"));
            observed = true;
            updateSize();
            start();
        } catch (error) {
            showFallback(error);
        }
    };

    if ("IntersectionObserver" in window) {
        observer = new IntersectionObserver((entries) => {
            observed = Boolean(entries[0]?.isIntersecting);
            if (observed && container.dataset.sceneStarted !== "true") mount();
            else if (!observed) {
                running = false;
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
            } else {
                start();
            }
        }, { rootMargin: "140px" });
        observer.observe(container);
    } else {
        observed = true;
        mount();
    }
}
document.addEventListener("click", async (event) => {
    const button = event.target.closest?.("[data-copy-value]");
    if (!button) return;
    const value = button.dataset.copyValue || "";
    if (!value) return;
    const language = String(localStorage.getItem("knowme-language") || document.documentElement.lang || "en").slice(0, 2).toLowerCase();
    const message = (key) => getTranslation(language, `aiConnections.agentManager.${key}`);
    const status = button.closest(".kn-agent-endpoint-bar")?.querySelector(".kn-agent-copy-status")
        || document.querySelector("[data-agent-copy-status]");
    try {
        if (navigator.clipboard?.writeText) {
            await navigator.clipboard.writeText(value);
        } else {
            const input = document.createElement("textarea");
            input.value = value;
            input.setAttribute("readonly", "");
            input.style.position = "fixed";
            input.style.opacity = "0";
            document.body.appendChild(input);
            input.select();
            const copied = document.execCommand("copy");
            input.remove();
            if (!copied) throw new Error("copy unavailable");
        }
        if (status) status.textContent = message("copied");
    } catch {
        if (status) status.textContent = message("copyFailed");
    }
});

if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", initKnowmeAgentMenu, { once: true });
    document.addEventListener("DOMContentLoaded", initAgentManagerWizard, { once: true });
    document.addEventListener("DOMContentLoaded", initAgentConnectionStatusPolling, { once: true });
    document.addEventListener("DOMContentLoaded", initAgentManagerHub, { once: true });
} else {
    initKnowmeAgentMenu();
    initAgentManagerWizard();
    initAgentConnectionStatusPolling();
    initAgentManagerHub();
}
