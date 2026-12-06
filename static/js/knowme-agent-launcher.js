/*
 * KNOWME Agent launcher.
 * The header control is available on every public route. Three.js is loaded
 * lazily for this small decorative scene; connection/authentication remains
 * server-side and is never simulated by this UI.
 */
export function initKnowmeAgentMenu() {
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
            cursor: "Cursor",
            other: "Another agent",
            chatgptNote: "OpenAI assistant",
            claudeNote: "Anthropic assistant",
            cursorNote: "AI coding workspace",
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
            cursor: "Cursor",
            other: "Այլ Agent",
            chatgptNote: "OpenAI օգնական",
            claudeNote: "Anthropic օգնական",
            cursorNote: "AI ծրագրավորման միջավայր",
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
            cursor: "Cursor",
            other: "Другой Agent",
            chatgptNote: "Помощник OpenAI",
            claudeNote: "Помощник Anthropic",
            cursorNote: "AI-среда разработки",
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
        <button type="button" class="kn-agent-dialog-close" aria-label="Close">×</button>
        <div class="kn-agent-dialog-topline">
          <span class="kn-agent-dialog-orb" aria-hidden="true"><i class="kn-agent-dialog-orb-core"></i></span>
          <span><span class="kn-agent-dialog-kicker"></span><span class="kn-agent-dialog-subkicker"></span></span>
        </div>
        <h2 class="kn-agent-dialog-title" id="knAgentTitle"></h2>
        <p class="kn-agent-dialog-copy" id="knAgentCopy"></p>
        <div class="kn-agent-provider-heading"><strong class="kn-agent-provider-label"></strong><span class="kn-agent-provider-caption"></span></div>
        <div class="kn-agent-providers" role="group" aria-label="Choose an AI client">
          <button type="button" class="kn-agent-provider" data-agent-client="chatgpt" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true">◎</span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">ChatGPT</span><small class="kn-agent-provider-note"></small></span></button>
          <button type="button" class="kn-agent-provider" data-agent-client="claude" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true">✳</span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">Claude</span><small class="kn-agent-provider-note"></small></span></button>
          <button type="button" class="kn-agent-provider" data-agent-client="cursor" aria-pressed="false"><span class="kn-agent-provider-top"><span class="kn-agent-provider-mark" aria-hidden="true">⌘</span><span class="kn-agent-provider-check" aria-hidden="true">✓</span></span><span><span class="kn-agent-provider-name">Cursor</span><small class="kn-agent-provider-note"></small></span></button>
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
    let selectedClient = "";
    let language = currentLanguage();
    const t = (key) => translations[language][key] || translations.en[key] || key;

    const clientNames = { chatgpt: "ChatGPT", claude: "Claude", cursor: "Cursor", other: "Other AI Agent" };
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
        renderText();
    }

    function openMenu() {
        launcher.setAttribute("aria-expanded", "true");
        overlay.classList.add("is-open");
        overlay.setAttribute("aria-hidden", "false");
        document.body.classList.add("kn-agent-menu-open");
        renderText();
        window.requestAnimationFrame(() => closeButton.focus());
    }

    function closeMenu(restoreFocus = false) {
        launcher.setAttribute("aria-expanded", "false");
        overlay.classList.remove("is-open");
        overlay.setAttribute("aria-hidden", "true");
        document.body.classList.remove("kn-agent-menu-open");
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
        button.addEventListener("click", () => selectClient(button.dataset.agentClient));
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

async function mountAgentOrb(canvas, button) {
    if (!canvas || !canvas.isConnected || button.dataset.threeReady === "true") return;
    button.dataset.threeReady = "true";

    let renderer;
    let frame = 0;
    let resizeObserver;
    let disposed = false;

    try {
        const THREE = await import("./vendor/three.module.js");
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
        renderer.setPixelRatio(Math.min(1.35, window.devicePixelRatio || 1));
        renderer.setSize(68, 68, false);
        renderer.setClearColor(0x000000, 0);
        if ("outputColorSpace" in renderer && THREE.SRGBColorSpace) renderer.outputColorSpace = THREE.SRGBColorSpace;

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
            new THREE.IcosahedronGeometry(0.38, 1),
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
            new THREE.TorusGeometry(0.62, 0.018, 6, 52),
            new THREE.MeshBasicMaterial({ color: 0x64a9ff, transparent: true, opacity: 0.78 })
        );
        ringOne.rotation.set(0.92, 0.2, -0.32);
        coreGroup.add(ringOne);
        const ringTwo = new THREE.Mesh(
            new THREE.TorusGeometry(0.72, 0.009, 5, 52),
            new THREE.MeshBasicMaterial({ color: 0xf05c82, transparent: true, opacity: 0.70 })
        );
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

        const starPositions = new Float32Array(42 * 3);
        for (let index = 0; index < 42; index += 1) {
            starPositions[index * 3] = (Math.random() - 0.5) * 2.6;
            starPositions[index * 3 + 1] = (Math.random() - 0.5) * 2.6;
            starPositions[index * 3 + 2] = (Math.random() - 0.5) * 0.8 - 0.3;
        }
        const starGeometry = new THREE.BufferGeometry();
        starGeometry.setAttribute("position", new THREE.BufferAttribute(starPositions, 3));
        const starMaterial = new THREE.PointsMaterial({ size: 0.023, color: 0xbad9ff, transparent: true, opacity: 0.62, depthWrite: false });
        scene.add(new THREE.Points(starGeometry, starMaterial));

        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        const cores = Number(navigator.hardwareConcurrency) || 0;
        const memory = Number(navigator.deviceMemory) || 0;
        const lowPower = (cores > 0 && cores <= 2) || (memory > 0 && memory <= 2);
        const fpsInterval = window.matchMedia?.("(pointer: coarse)").matches ? 1000 / 18 : 1000 / 26;
        let previous = 0;
        let lastRender = 0;
        let isPaused = document.hidden;

        const renderStatic = () => renderer.render(scene, camera);
        const animate = (now) => {
            frame = 0;
            if (disposed || isPaused || document.hidden || !canvas.isConnected) return;
            if (now - lastRender < (lowPower ? 1000 / 14 : fpsInterval)) {
                frame = window.requestAnimationFrame(animate);
                return;
            }
            const delta = previous ? Math.min((now - previous) / 1000, 0.05) : 1 / 60;
            previous = now;
            lastRender = now;
            const isOpen = button.getAttribute("aria-expanded") === "true";
            const speed = isOpen ? 0.92 : 0.34;
            coreGroup.rotation.y += delta * speed;
            coreGroup.rotation.x = Math.sin(now * 0.00045) * 0.12;
            ringOne.rotation.z += delta * speed * 0.68;
            ringTwo.rotation.x += delta * speed * 0.48;
            nodes.forEach((node, index) => {
                const angle = node.userData.phase + now * 0.00036 * (index % 2 ? -1 : 1);
                const radius = node.userData.radius;
                node.position.set(Math.cos(angle) * radius, Math.sin(angle * 1.08) * radius * 0.72, Math.sin(angle * 2) * 0.15);
            });
            renderer.render(scene, camera);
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
                renderer.setSize(68, 68, false);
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

// Initialize on both the global header and the Start Project builder route.
initKnowmeAgentMenu();
