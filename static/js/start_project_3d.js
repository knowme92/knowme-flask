/* KNOWME Studio Start Project bundle.
 * Includes the Three.js scene, route text interaction and safe AI Website Builder.
 * Consolidated from start_project_3d.js + start_project_ai_builder.js.
 */
import * as THREE from "./vendor/three.module.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";

/* Shared KNOWME Agent launcher is also loaded by base.html on every public route. */
/* Agent launcher is loaded globally by base.html through the shared site script. */

(() => {
    "use strict";

    const hero = document.querySelector("[data-sp3d-hero]");
    const form = document.getElementById("startProjectForm");
    if (!hero || !form) return;

    const canvas = hero.querySelector("#sp3dCanvas");
    const status = hero.querySelector("#sp3dStatus");
    const heroTitle = hero.querySelector("#sp3dHeroTitle");
    const syncRippleText = () => {
        if (heroTitle) heroTitle.setAttribute("data-ripple-text", (heroTitle.textContent || "").trim());
    };
    syncRippleText();
    if (heroTitle && "MutationObserver" in window) {
        new MutationObserver(syncRippleText).observe(heroTitle, {
            childList: true,
            characterData: true,
            subtree: true
        });
    }
    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const coarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const hardwareCores = Math.max(0, Number(navigator.hardwareConcurrency) || 0);
    const deviceMemory = Math.max(0, Number(navigator.deviceMemory) || 0);
    const displayDpr = Math.max(1, Number(window.devicePixelRatio) || 1);
    const estimatedScreenPixels = Math.max(1, window.innerWidth || 1) *
        Math.max(1, window.innerHeight || 1) * displayDpr * displayDpr;
    const hardwareUnknown = !hardwareCores && !deviceMemory;
    const veryLowPower = (hardwareCores > 0 && hardwareCores <= 2) ||
        (deviceMemory > 0 && deviceMemory <= 2) || estimatedScreenPixels >= 20_000_000;
    // Touch screens are not automatically weak. Use CPU/RAM/pixel workload;
    // only fall back to a conservative profile when the browser reports no data.
    const lowPower = veryLowPower ||
        (hardwareCores > 0 && hardwareCores <= 4) ||
        (deviceMemory > 0 && deviceMemory <= 4) ||
        estimatedScreenPixels >= 14_000_000 ||
        (hardwareUnknown && coarsePointer);


    // ---------------------------------------------------------------------
    // Three.js liquid typography: damped 3D glyph/word motion on this route.
    // Text stays real, selectable DOM content; THREE vectors drive a short,
    // spring-like displacement that settles back to its exact resting state.
    // Textareas, selects, buttons and links are intentionally excluded.
    // ---------------------------------------------------------------------
    function initThreeLiquidTypography() {
        const route = hero.closest(".start-project-page");
        if (!route || reducedMotion) return;

        const targetSelector = [
            "[data-sp3d-liquid-text]",
            ".sp3d-brand",
            ".sp3d-top-meta > span",
            ".sp3d-manifesto > span",
            ".sp3d-bottom-left > span",
            ".sp3d-bottom-left > small",
            ".sp3d-scroll-cta > span",
            ".sp3d-status > span",
            ".sp3d-camera-tools .sp3d-camera-help",
            ".sp3d-object-label > b",
            ".sp3d-title-block > .sp3d-eyebrow",
            ".sp-ai-builder-heading .sp-ai-eyebrow",
            ".sp-ai-message-bubble p",
            ".sp-ai-builder h2",
            ".sp-ai-builder h3",
            ".sp-ai-builder p",
            ".sp-ai-builder small",
            ".sp-ai-builder strong",
            ".sp-ai-control-field > label",
            ".sp-ai-upload-zone strong",
            ".sp-ai-upload-zone small",
            ".sp-ai-blueprint-summary p",
            ".sp-ai-section-chips > *",
            ".sp-ai-panel-title small",
            ".sp-ai-status > span",
            ".sp-ai-model-picker-copy label > span",
            ".sp-ai-model-picker-copy small",
            ".sp-ai-control-field > label > span",
            ".sp-ai-color-field > span",
            ".sp-ai-disclaimer",
            ".sp-ai-composer-hint",
            ".sp-ai-section-chip",
            ".sp-ai-subhead > span",
            ".sp-ai-subhead > small",
            ".sp-ai-blueprint-footer > span",
            ".sp-ai-blueprint-state",
            ".sp-vortex-status",
            ".sp-preview-heading .sp-ai-eyebrow",
            ".sp-preview-live-dot > span",
            ".sp-preview-meta > span",
            ".sp-ai-upload-note",
            ".sp-ai-image-status",
            ".sp-vortex-field > span",
            ".sp-vortex-consent > span",
            ".sp-vortex-footer > span",
            ".sp-codex-primary-lockup",
            ".sp-codex-copy > strong",
            ".sp-codex-copy > p",
            ".sp-codex-status > span",
            ".sp-footer > span",
            ".sp-ai-builder-brandline .sp-ai-brand-segment",
            ".sp-section-heading h3",
            ".sp-section-heading p",
            ".sp-aside h2",
            ".sp-aside > p",
            ".sp-process-item strong",
            ".sp-process-item small",
            ".sp-form-kicker",
            ".sp-form-top h2",
            ".sp-step-indicators b",
            ".sp-choice-card > strong",
            ".sp-choice-card > small",
            ".sp-style-card > strong",
            ".sp-style-card > small",
            ".sp-pill-option > span",
            ".sp-check-card > span",
            ".sp-asset-heading h3",
            ".sp-asset-heading p",
            ".sp-asset-card strong",
            ".sp-asset-card small",
            ".sp-asset-empty strong",
            ".sp-asset-empty p",
            ".sp-asset-empty small",
            ".sp-asset-license-note",
            ".sp-field > span",
            ".sp-field > small",
            ".sp-summary-heading",
            ".sp-summary-content",
            ".sp-validation-message",
            ".sp-security-baseline",
            ".sp-footer > a",
            ".sp-codex-signoff .sp-codex-copy > *"
        ].join(",");

        const glyphModeSelector = [
            ".topbar .logo",
            ".sp3d-brand",
            ".sp3d-title-block h1",
            ".sp-ai-builder-heading h2",
            ".sp-ai-panel-title h3",
            ".sp-ai-blueprint-heading h3",
            ".sp-vortex-handoff-heading h3",
            ".sp-section-heading h3",
            ".sp-asset-heading h3",
            ".sp-preview-heading h3",
            ".sp-ai-blueprint-heading h3",
            ".sp-vortex-handoff-heading h3",
            ".sp-footer > span:first-child",
            ".sp-codex-primary-lockup",
            ".sp-ai-builder-brandline .sp-ai-brand-segment",
            ".sp-aside h2",
            ".sp-form-top h2"
        ].join(",");
        const globalBrand = document.querySelector(".topbar .logo");

        const activeGlyphs = [];
        const maxAnimatedTextNodes = veryLowPower ? 180 : (lowPower ? 300 : 720);
        const viewportMargin = 110;
        const pointerTarget = new THREE.Vector2(-10000, -10000);
        const pointerCurrent = new THREE.Vector2(-10000, -10000);
        const pointerDelta = new THREE.Vector2();
        let pointerEnergy = 0;
        let animationFrame = 0;
        let previousFrame = 0;
        let previousPointerTime = 0;
        let hasPointerPosition = false;
        let isTouchPointerActive = false;
        let previousPointerX = 0;
        let previousPointerY = 0;
        let observerFrame = 0;
        let isPageVisible = !document.hidden;

        const segmenter = typeof Intl.Segmenter === "function"
            ? new Intl.Segmenter(undefined, { granularity: "grapheme" })
            : null;

        function graphemes(value) {
            return segmenter
                ? Array.from(segmenter.segment(value), (entry) => entry.segment)
                : Array.from(value);
        }

        function buildTextRuns(element) {
            if (!(element instanceof HTMLElement)) return;
            if (element.closest("input, textarea, select, button, [contenteditable='true']")) return;

            const source = element.textContent || "";
            if (!source.trim()) return;
            if (element.dataset.sp3dWrappedText === source && element.querySelector(".sp3d-liquid-word, .sp3d-liquid-glyph")) return;

            const useGlyphs = element.dataset.sp3dLiquidText === "glyphs" || element.matches(glyphModeSelector);
            const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT, {
                acceptNode(node) {
                    if (!node.nodeValue || !node.nodeValue.trim()) return NodeFilter.FILTER_REJECT;
                    if (node.parentElement?.closest(".sp3d-liquid-word, .sp3d-liquid-glyph, input, textarea, select, button, [contenteditable='true']")) {
                        return NodeFilter.FILTER_REJECT;
                    }
                    return NodeFilter.FILTER_ACCEPT;
                }
            });
            const textNodes = [];
            while (walker.nextNode()) textNodes.push(walker.currentNode);

            textNodes.forEach((textNode) => {
                const textValue = textNode.nodeValue || "";
                const tokens = textValue.match(/\s+|[^\s]+/gu) || [textValue];
                const fragment = document.createDocumentFragment();
                tokens.forEach((token) => {
                    if (/^\s+$/u.test(token)) {
                        fragment.appendChild(document.createTextNode(token));
                        return;
                    }
                    const word = document.createElement("span");
                    word.className = "sp3d-liquid-word";
                    if (useGlyphs) {
                        graphemes(token).forEach((character) => {
                            const glyph = document.createElement("span");
                            glyph.className = "sp3d-liquid-glyph";
                            glyph.textContent = character;
                            word.appendChild(glyph);
                        });
                    } else {
                        word.textContent = token;
                    }
                    fragment.appendChild(word);
                });
                textNode.parentNode?.replaceChild(fragment, textNode);
            });

            element.dataset.sp3dWrappedText = source;
            if (useGlyphs && (!element.hasAttribute("aria-label") || element.dataset.sp3dManagedAria === "true")) {
                element.setAttribute("aria-label", source);
                element.dataset.sp3dManagedAria = "true";
            }
            element.classList.add("sp3d-liquid-text");
        }

        function isNearViewport(element) {
            const rect = element.getBoundingClientRect();
            return rect.bottom >= -viewportMargin &&
                rect.top <= window.innerHeight + viewportMargin &&
                rect.right >= -viewportMargin &&
                rect.left <= window.innerWidth + viewportMargin;
        }

        function rebuildTargets() {
            // Wrapping only the current viewport and its near neighbors avoids
            // creating thousands of animated spans on long forms and small devices.
            route.querySelectorAll(targetSelector).forEach((element) => {
                if (isNearViewport(element)) buildTextRuns(element);
            });
            if (globalBrand) buildTextRuns(globalBrand);

            activeGlyphs.length = 0;
            const animatedNodes = [
                ...route.querySelectorAll(".sp3d-liquid-word, .sp3d-liquid-glyph"),
                ...(globalBrand ? globalBrand.querySelectorAll(".sp3d-liquid-word, .sp3d-liquid-glyph") : [])
            ];
            const uniqueNodes = new Set(animatedNodes);
            uniqueNodes.forEach((element) => {
                if (activeGlyphs.length >= maxAnimatedTextNodes || !isNearViewport(element)) return;
                activeGlyphs.push({
                    element,
                    position: new THREE.Vector3(),
                    rotation: new THREE.Vector3(),
                    rest: new THREE.Vector3(),
                    bounds: null
                });
            });
            measureTargets();
        }

        function measureTargets() {
            activeGlyphs.forEach((item) => {
                const rect = item.element.getBoundingClientRect();
                item.bounds = {
                    left: rect.left,
                    top: rect.top,
                    width: rect.width,
                    height: rect.height
                };
            });
        }

        function scheduleRebuild() {
            if (observerFrame) return;
            observerFrame = window.requestAnimationFrame(() => {
                observerFrame = 0;
                rebuildTargets();
            });
        }

        function scheduleAnimation() {
            if (!animationFrame && isPageVisible) {
                animationFrame = window.requestAnimationFrame(animateTypography);
            }
        }

        function onPointerMove(event) {
            if ((event.pointerType === "touch" && !isTouchPointerActive) ||
                (event.pointerType === "mouse" && event.buttons !== 0)) return;
            if (event.target?.closest?.("input, textarea, select, button, [contenteditable='true'], a:not(.logo):not(.sp3d-brand)")) {
                pointerEnergy = 0;
                scheduleAnimation();
                return;
            }

            if (!hasPointerPosition) {
                pointerCurrent.set(event.clientX, event.clientY);
                hasPointerPosition = true;
            }
            pointerTarget.set(event.clientX, event.clientY);
            const now = performance.now();
            const elapsed = previousPointerTime ? Math.max(8, now - previousPointerTime) : 16;
            const distance = Math.hypot(event.clientX - previousPointerX, event.clientY - previousPointerY);
            const speed = distance / elapsed;
            const impulse = THREE.MathUtils.clamp(0.12 + speed * 0.52, 0.12, 0.72);
            pointerEnergy = Math.max(pointerEnergy, impulse);
            previousPointerX = event.clientX;
            previousPointerY = event.clientY;
            previousPointerTime = now;
            scheduleAnimation();
        }

        function releasePointer() {
            isTouchPointerActive = false;
            pointerEnergy = 0;
            scheduleAnimation();
        }

        function onTouchDown(event) {
            if (event.pointerType !== "touch") return;
            if (event.target?.closest?.("input, textarea, select, button, a, [contenteditable='true']")) return;
            isTouchPointerActive = true;
            pointerCurrent.set(event.clientX, event.clientY);
            pointerTarget.set(event.clientX, event.clientY);
            hasPointerPosition = true;
            pointerEnergy = Math.max(pointerEnergy, 0.34);
            scheduleAnimation();
        }

        function animateTypography(now) {
            animationFrame = 0;
            if (!isPageVisible || document.hidden) return;

            const delta = previousFrame ? Math.min((now - previousFrame) / 1000, 0.04) : 1 / 60;
            previousFrame = now;
            pointerCurrent.lerp(pointerTarget, 1 - Math.exp(-delta * 16));
            pointerEnergy = THREE.MathUtils.damp(pointerEnergy, 0, 3.8, delta);

            let unsettled = false;
            const time = now * 0.001;
            const radius = lowPower ? 126 : 188;

            for (const item of activeGlyphs) {
                if (!item.element.isConnected || !item.bounds) continue;

                const bounds = item.bounds;
                const centerX = bounds.left + bounds.width * 0.5;
                const centerY = bounds.top + bounds.height * 0.52;
                pointerDelta.set(centerX - pointerCurrent.x, centerY - pointerCurrent.y);
                const distance = pointerDelta.length();
                const normalizedDistance = Math.min(1, distance / radius);
                const influence = Math.exp(-(normalizedDistance * normalizedDistance) * 3.1);
                const wave = Math.sin(distance * 0.032 - time * 4.35);
                const amount = influence * pointerEnergy;

                const nx = distance > 0.001 ? pointerDelta.x / distance : 0;
                const ny = distance > 0.001 ? pointerDelta.y / distance : 0;
                const strengthScale = lowPower ? 0.72 : 1;
                const targetX = (-ny * 2.65 * amount + nx * wave * 1.05 * amount) * strengthScale;
                const targetY = (nx * 2.1 * amount + ny * wave * 0.92 * amount) * strengthScale;
                const targetZ = wave * 6.8 * amount * strengthScale;
                const targetRotX = (-ny * 3.8 * amount + wave * 0.9 * amount) * strengthScale;
                const targetRotY = (nx * 4.2 * amount - wave * 1.0 * amount) * strengthScale;
                const targetRotZ = nx * ny * 1.5 * amount * strengthScale;

                item.position.x = THREE.MathUtils.damp(item.position.x, targetX, 12.5, delta);
                item.position.y = THREE.MathUtils.damp(item.position.y, targetY, 12.5, delta);
                item.position.z = THREE.MathUtils.damp(item.position.z, targetZ, 11.5, delta);
                item.rotation.x = THREE.MathUtils.damp(item.rotation.x, targetRotX, 11.5, delta);
                item.rotation.y = THREE.MathUtils.damp(item.rotation.y, targetRotY, 11.5, delta);
                item.rotation.z = THREE.MathUtils.damp(item.rotation.z, targetRotZ, 11.5, delta);

                const moving = item.position.lengthSq() > 0.006 || item.rotation.lengthSq() > 0.006;
                if (moving || amount > 0.004) {
                    const p = item.position;
                    const r = item.rotation;
                    item.element.style.willChange = "transform";
                    item.element.style.transform = `translate3d(${p.x.toFixed(2)}px,${p.y.toFixed(2)}px,${p.z.toFixed(2)}px) rotateX(${r.x.toFixed(2)}deg) rotateY(${r.y.toFixed(2)}deg) rotateZ(${r.z.toFixed(2)}deg)`;
                    unsettled = true;
                } else if (item.element.style.transform) {
                    item.element.style.transform = "";
                    item.element.style.willChange = "";
                    item.position.set(0, 0, 0);
                    item.rotation.set(0, 0, 0);
                }
            }

            if (pointerEnergy > 0.006 || unsettled) scheduleAnimation();
            else previousFrame = 0;
        }

        rebuildTargets();

        const contentObserver = new MutationObserver(scheduleRebuild);
        contentObserver.observe(route, { childList: true, characterData: true, subtree: true });
        if (globalBrand) contentObserver.observe(globalBrand, { childList: true, characterData: true, subtree: true });
        document.addEventListener("pointermove", onPointerMove, { passive: true });
        document.addEventListener("pointerdown", onTouchDown, { passive: true });
        document.addEventListener("pointerup", releasePointer, { passive: true });
        document.addEventListener("pointercancel", releasePointer, { passive: true });
        window.addEventListener("pointerout", (event) => {
            if (!event.relatedTarget) releasePointer();
        }, { passive: true });
        window.addEventListener("blur", releasePointer, { passive: true });
        window.addEventListener("resize", scheduleRebuild, { passive: true });
        window.addEventListener("scroll", scheduleRebuild, { passive: true });
        document.addEventListener("visibilitychange", () => {
            isPageVisible = !document.hidden;
            if (!isPageVisible) {
                if (animationFrame) window.cancelAnimationFrame(animationFrame);
                animationFrame = 0;
                releasePointer();
            } else {
                measureTargets();
            }
        });

        if ("ResizeObserver" in window) {
            const resizeObserver = new ResizeObserver(measureTargets);
            resizeObserver.observe(route);
            window.addEventListener("pagehide", () => resizeObserver.disconnect(), { once: true });
        }
        window.addEventListener("pagehide", () => {
            contentObserver.disconnect();
            if (animationFrame) window.cancelAnimationFrame(animationFrame);
            if (observerFrame) window.cancelAnimationFrame(observerFrame);
        }, { once: true });
    }

    initThreeLiquidTypography();

    // ---------------------------------------------------------------------
    // A compact live-preview 3D signature. It decorates the preview heading,
    // never overlays the iframe, and uses very few draw calls. Touch devices
    // retain a CSS fallback so the route stays light on smaller GPUs.
    // ---------------------------------------------------------------------
    function initLivePreviewThreeAccent() {
        const canvas = document.getElementById("spPreview3dCanvas");
        const preview = canvas?.closest(".sp-ai-live-preview");
        if (!canvas || !preview || reducedMotion) return;

        const veryLowMemory = veryLowPower;
        if (veryLowMemory) {
            canvas.hidden = true;
            preview.classList.add("sp-preview-3d-css-fallback");
            return;
        }

        let accentRenderer;
        try {
            accentRenderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: !lowPower,
                powerPreference: "low-power",
                premultipliedAlpha: true
            });
        } catch {
            canvas.hidden = true;
            preview.classList.add("sp-preview-3d-css-fallback");
            return;
        }

        const width = Math.max(120, canvas.clientWidth || 180);
        const height = Math.max(54, canvas.clientHeight || 78);
        const graphicsQuality = window.KnowmeGraphicsQuality?.create(accentRenderer, {
            onChange: (tier) => {
                if (orbitC) orbitC.visible = tier !== "low";
                if (coreMaterial) coreMaterial.roughness = tier === "low" ? 0.42 : 0.24;
            }
        });
        if (!graphicsQuality) accentRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 0.92 : 1.3));
        accentRenderer.setSize(width, height, false);
        accentRenderer.setClearColor(0x000000, 0);
        accentRenderer.outputColorSpace = THREE.SRGBColorSpace;
        accentRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        accentRenderer.toneMappingExposure = 1.08;

        const accentScene = new THREE.Scene();
        const accentCamera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
        accentCamera.position.set(0, 0, 4.2);
        const accentTier = graphicsQuality?.tier || (lowPower ? "medium" : "high");

        accentScene.add(new THREE.AmbientLight(0xc8e7ff, 1.1));
        const keyLight = new THREE.PointLight(0x67bbff, 2.2, 9);
        keyLight.position.set(-1.4, 1.2, 2.4);
        accentScene.add(keyLight);
        const warmLight = new THREE.PointLight(0xff4058, 1.05, 8);
        warmLight.position.set(1.6, -0.8, 1.8);
        accentScene.add(warmLight);
        const whiteRim = new THREE.PointLight(0xf4f8ff, 0.9, 7);
        whiteRim.position.set(0.2, 1.8, 1.6);
        accentScene.add(whiteRim);

        const system = new THREE.Group();
        accentScene.add(system);

        const coreMaterial = new THREE.MeshPhysicalMaterial({
            color: 0xc8e7ff,
            metalness: 0.5,
            roughness: 0.24,
            clearcoat: 0.92,
            clearcoatRoughness: 0.18,
            emissive: 0x183f69,
            emissiveIntensity: 0.34
        });
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, accentTier === "high" ? 2 : accentTier === "medium" ? 1 : 0), coreMaterial);
        core.name = "KNOWME_LivePreview_Core";
        system.add(core);

        const wire = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.535, accentTier === "high" ? 1 : 0),
            new THREE.MeshBasicMaterial({
                color: 0xc5eaff,
                wireframe: true,
                transparent: true,
                opacity: 0.16,
                depthWrite: false
            })
        );
        system.add(wire);

        const orbitA = new THREE.Mesh(
            new THREE.TorusGeometry(0.9, 0.008, 5, accentTier === "high" ? 112 : accentTier === "medium" ? 64 : 44),
            new THREE.MeshBasicMaterial({ color: 0x69c8ff, transparent: true, opacity: 0.6, depthWrite: false })
        );
        orbitA.rotation.set(1.12, 0.18, -0.42);
        system.add(orbitA);

        const orbitB = new THREE.Mesh(
            new THREE.TorusGeometry(0.76, 0.006, 5, accentTier === "high" ? 96 : accentTier === "medium" ? 56 : 40),
            new THREE.MeshBasicMaterial({ color: 0xff7484, transparent: true, opacity: 0.43, depthWrite: false })
        );
        orbitB.rotation.set(0.48, 1.05, 0.58);
        system.add(orbitB);

        const orbitC = new THREE.Mesh(
            new THREE.TorusGeometry(1.02, 0.0035, 4, accentTier === "high" ? 112 : accentTier === "medium" ? 64 : 44),
            new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0.23, depthWrite: false })
        );
        orbitC.visible = accentTier !== "low";
        orbitC.rotation.set(0.82, 0.42, 0.94);
        system.add(orbitC);

        const satellite = new THREE.Mesh(
            new THREE.SphereGeometry(0.075, accentTier === "high" ? 16 : accentTier === "medium" ? 10 : 7,
                accentTier === "high" ? 12 : accentTier === "medium" ? 8 : 5),
            new THREE.MeshStandardMaterial({ color: 0xf0f8ff, emissive: 0x65baff, emissiveIntensity: 0.7, roughness: 0.26 })
        );
        const satellitePivot = new THREE.Group();
        satellite.position.set(0.9, 0, 0);
        satellitePivot.add(satellite);
        satellitePivot.rotation.set(1.12, 0.18, -0.42);
        system.add(satellitePivot);

        let frameId = 0;
        let lastRenderTime = 0;
        let inViewport = false;
        let disposed = false;

        const draw = (time) => {
            frameId = 0;
            if (disposed || !inViewport || document.hidden) return;
            const frameInterval = graphicsQuality?.frameIntervalMs || 0;
            if (frameInterval && lastRenderTime && time - lastRenderTime < frameInterval) {
                frameId = window.requestAnimationFrame(draw);
                return;
            }
            const frameTime = lastRenderTime ? time - lastRenderTime : 1000 / 60;
            const delta = Math.min(frameTime / 1000, 0.04);
            lastRenderTime = time;
            const seconds = time * 0.001;
            system.rotation.y += delta * 0.16;
            system.rotation.x = Math.sin(seconds * 0.34) * 0.075;
            core.rotation.set(seconds * 0.11, seconds * 0.19, seconds * 0.07);
            wire.rotation.copy(core.rotation);
            orbitA.rotation.z += delta * 0.075;
            orbitB.rotation.y -= delta * 0.055;
            orbitC.rotation.x += delta * 0.022;
            satellitePivot.rotation.y += delta * 0.42;
            satellitePivot.rotation.z = Math.sin(seconds * 0.62) * 0.12;
            system.position.y = Math.sin(seconds * 0.72) * 0.035;
            if (graphicsQuality) graphicsQuality.render(accentScene, accentCamera, frameTime, time);
            else accentRenderer.render(accentScene, accentCamera);
            frameId = window.requestAnimationFrame(draw);
        };

        const start = () => {
            if (!frameId && inViewport && !document.hidden && !disposed) frameId = window.requestAnimationFrame(draw);
        };
        const stop = () => {
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = 0;
            lastRenderTime = 0;
        };

        const resizeAccent = () => {
            const nextWidth = Math.max(120, canvas.clientWidth || 180);
            const nextHeight = Math.max(54, canvas.clientHeight || 78);
            accentCamera.aspect = nextWidth / nextHeight;
            accentCamera.updateProjectionMatrix();
            if (graphicsQuality) graphicsQuality.refreshResolution();
            else accentRenderer.setSize(nextWidth, nextHeight, false);
        };
        const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(resizeAccent) : null;
        resizeObserver?.observe(canvas);
        if (!resizeObserver) window.addEventListener("resize", resizeAccent, { passive: true });
        const visibilityObserver = "IntersectionObserver" in window
            ? new IntersectionObserver((entries) => {
                inViewport = Boolean(entries[0]?.isIntersecting);
                if (inViewport) start();
                else stop();
            }, { rootMargin: "120px", threshold: 0.01 })
            : null;
        visibilityObserver?.observe(preview);
        if (!visibilityObserver) inViewport = true;

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && inViewport) start();
            else stop();
        });
        window.addEventListener("pagehide", () => {
            disposed = true;
            stop();
            resizeObserver?.disconnect();
            if (!resizeObserver) window.removeEventListener("resize", resizeAccent);
            visibilityObserver?.disconnect();
            [core.geometry, wire.geometry, orbitA.geometry, orbitB.geometry, orbitC.geometry, satellite.geometry].forEach((geometry) => geometry.dispose());
            [coreMaterial, wire.material, orbitA.material, orbitB.material, orbitC.material, satellite.material].forEach((material) => material.dispose());
            accentRenderer.dispose();
        }, { once: true });
        if (inViewport) start();
    }

    initLivePreviewThreeAccent();

    // ---------------------------------------------------------------------
    // KNOWME AI chat: a transparent, low-cost Three.js neon atmosphere.
    // Decorative only: no pointer capture, no DOM changes, no API coupling.
    // ---------------------------------------------------------------------
    function initChatThreeAtmosphere() {
        const panel = document.getElementById("spAiChatPanel");
        const canvas = document.getElementById("spAiChatThreeCanvas");
        if (!panel || !canvas) return;

        // Keep the chat responsive on very-low-power devices; its CSS glass
        // treatment remains visible as a graceful fallback.
        if (veryLowPower || !window.WebGLRenderingContext) {
            panel.dataset.spChatThree = "fallback";
            return;
        }

        let chatRenderer;
        try {
            chatRenderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: false,
                powerPreference: "low-power",
                depth: true,
                stencil: false,
                premultipliedAlpha: true
            });
        } catch {
            panel.dataset.spChatThree = "fallback";
            return;
        }

        let chatQuality = lowPower ? "medium" : "high";
        const graphicsQuality = window.KnowmeGraphicsQuality?.create(chatRenderer, {
            onChange: (tier) => {
                chatQuality = tier;
                const nextGeometry = new THREE.SphereGeometry(0.045,
                    tier === "high" ? 9 : tier === "medium" ? 7 : 5,
                    tier === "high" ? 8 : tier === "medium" ? 6 : 5);
                particleGeometry?.dispose();
                particleGeometry = nextGeometry;
                rebuildField(true);
            }
        });
        chatQuality = graphicsQuality?.tier || chatQuality;
        if (!graphicsQuality) chatRenderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, lowPower ? 0.85 : 1.0));
        chatRenderer.setClearColor(0x000000, 0);
        chatRenderer.outputColorSpace = THREE.SRGBColorSpace;
        chatRenderer.toneMapping = THREE.NoToneMapping;

        const chatScene = new THREE.Scene();
        const chatCamera = new THREE.OrthographicCamera(-3, 3, 4.2, -4.2, 0.1, 30);
        chatCamera.position.set(0, 0, 12);
        chatCamera.lookAt(0, 0, 0);

        const neonField = new THREE.Group();
        chatScene.add(neonField);
        const lineGeometry = [];
        const lineMaterials = [];
        const particles = [];
        let fieldAspect = 0;
        let particleGeometry = new THREE.SphereGeometry(0.045,
            chatQuality === "high" ? 9 : chatQuality === "medium" ? 7 : 5,
            chatQuality === "high" ? 8 : chatQuality === "medium" ? 6 : 5);

        function addTube(curve, color, radius, opacity, segments) {
            const geometry = new THREE.TubeGeometry(curve, segments, radius, 4, false);
            const material = new THREE.MeshBasicMaterial({
                color,
                transparent: true,
                opacity,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                toneMapped: false
            });
            const mesh = new THREE.Mesh(geometry, material);
            mesh.renderOrder = 2;
            neonField.add(mesh);
            lineGeometry.push(geometry);
            lineMaterials.push(material);
        }

        function clearField() {
            while (neonField.children.length) neonField.remove(neonField.children[0]);
            lineGeometry.splice(0).forEach((geometry) => geometry.dispose());
            lineMaterials.splice(0).forEach((material) => material.dispose());
            particles.length = 0;
        }

        function createWave(baseY, phase, color, particleColor, speed, opacityScale = 1) {
            const width = chatCamera.right - chatCamera.left;
            const span = width * 0.47;
            const points = [];
            const samples = chatQuality === "high" ? 52 : chatQuality === "medium" ? 34 : 24;
            for (let index = 0; index <= samples; index += 1) {
                const t = index / samples;
                const x = (t - 0.5) * 2 * span;
                const envelope = Math.sin(Math.PI * t);
                const y = baseY + Math.sin(t * 7.2 + phase) * 0.20 * envelope
                    + Math.sin(t * 16.5 + phase * 0.7) * 0.045 * envelope;
                const z = -0.38 + Math.sin(t * 5.4 + phase) * 0.12;
                points.push(new THREE.Vector3(x, y, z));
            }
            const curve = new THREE.CatmullRomCurve3(points);
            const segments = chatQuality === "high" ? 64 : chatQuality === "medium" ? 42 : 28;
            addTube(curve, color, 0.025, 0.075 * opacityScale, segments);
            addTube(curve, color, 0.0045, 0.58 * opacityScale, segments);

            const nodeMaterial = new THREE.MeshBasicMaterial({
                color: particleColor,
                transparent: true,
                opacity: 0.9,
                blending: THREE.AdditiveBlending,
                depthWrite: false,
                toneMapped: false
            });
            lineMaterials.push(nodeMaterial);
            const node = new THREE.Mesh(particleGeometry, nodeMaterial);
            neonField.add(node);
            particles.push({ curve, node, position: new THREE.Vector3(), speed, phase: phase / (Math.PI * 2) });
            return curve;
        }

        function rebuildField(forceRebuild = false) {
            const width = Math.max(1, panel.clientWidth);
            const height = Math.max(1, panel.clientHeight);
            const aspect = width / height;
            const halfHeight = 4.2;
            chatCamera.left = -halfHeight * aspect;
            chatCamera.right = halfHeight * aspect;
            chatCamera.top = halfHeight;
            chatCamera.bottom = -halfHeight;
            chatCamera.updateProjectionMatrix();
            if (graphicsQuality) graphicsQuality.refreshResolution();
            else chatRenderer.setSize(width, height, false);

            if (forceRebuild) {
                clearField();
                fieldAspect = 0;
                neonField.scale.x = 1;
            }
            if (!fieldAspect) {
                fieldAspect = aspect;
                createWave(3.48, 0.35, 0xff4058, 0xffe8ed, 0.035, 0.92);
                createWave(-3.48, 2.15, 0x329cff, 0xf2f8ff, 0.027, 0.94);
                createWave(0.15, 4.0, 0xdceeff, 0xff5870, 0.018, 0.23);
            } else {
                neonField.scale.x = THREE.MathUtils.clamp(aspect / fieldAspect, 0.5, 2.2);
            }
            renderChatFrame(0, true);
        }

        const scheduleFieldResize = () => rebuildField();

        let frameId = 0;
        let lastFrame = 0;
        let pageVisible = !document.hidden;
        let panelVisible = true;
        let disposed = false;

        function renderChatFrame(time = 0, staticFrame = false, frameTimeMs = 1000 / 60) {
            if (disposed) return;
            const seconds = time * 0.001;
            if (!staticFrame && !reducedMotion) {
                neonField.rotation.z = Math.sin(seconds * 0.19) * 0.012;
                neonField.rotation.y = Math.sin(seconds * 0.23) * 0.025;
                neonField.position.y = Math.sin(seconds * 0.32) * 0.035;
            }
            for (let index = 0; index < particles.length; index += 1) {
                const particle = particles[index];
                const u = staticFrame || reducedMotion
                    ? ((particle.phase + 1) % 1)
                    : ((seconds * particle.speed + particle.phase + 1) % 1);
                particle.curve.getPointAt(u, particle.position);
                particle.node.position.copy(particle.position);
                const pulse = (!staticFrame && !reducedMotion)
                    ? 0.72 + Math.sin(seconds * 2.0 + particle.phase * 6) * 0.22
                    : 0.86;
                particle.node.scale.setScalar(pulse);
            }
            if (!staticFrame && graphicsQuality) graphicsQuality.render(chatScene, chatCamera, frameTimeMs, time);
            else chatRenderer.render(chatScene, chatCamera);
        }

        function stop() {
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = 0;
            lastFrame = 0;
        }

        function draw(time) {
            frameId = 0;
            if (disposed || !pageVisible || !panelVisible || document.hidden) return;
            const minFrameGap = graphicsQuality?.frameIntervalMs || 0;
            if (!lastFrame || time - lastFrame >= minFrameGap) {
                const frameTime = lastFrame ? time - lastFrame : 1000 / 60;
                renderChatFrame(time, false, frameTime);
                lastFrame = time;
            }
            if (!reducedMotion) frameId = window.requestAnimationFrame(draw);
        }

        function start() {
            if (disposed || !pageVisible || !panelVisible || document.hidden || reducedMotion) {
                if (reducedMotion && !disposed) renderChatFrame(0, true);
                return;
            }
            if (!frameId) frameId = window.requestAnimationFrame(draw);
        }

        const resizeObserver = "ResizeObserver" in window
            ? new ResizeObserver(scheduleFieldResize)
            : null;
        resizeObserver?.observe(panel);
        if (!resizeObserver) window.addEventListener("resize", scheduleFieldResize, { passive: true });

        const visibilityObserver = "IntersectionObserver" in window
            ? new IntersectionObserver((entries) => {
                panelVisible = Boolean(entries[0]?.isIntersecting);
                if (panelVisible) start();
                else stop();
            }, { threshold: 0.02, rootMargin: "100px" })
            : null;
        visibilityObserver?.observe(panel);

        document.addEventListener("visibilitychange", () => {
            pageVisible = !document.hidden;
            if (pageVisible) start();
            else stop();
        });

        window.addEventListener("pagehide", () => {
            disposed = true;
            stop();
            resizeObserver?.disconnect();
            visibilityObserver?.disconnect();
            if (!resizeObserver) window.removeEventListener("resize", scheduleFieldResize);
            clearField();
            particleGeometry.dispose();
            chatRenderer.dispose();
        }, { once: true });

        panel.dataset.spChatThree = "ready";
        rebuildField();
        if (!reducedMotion) start();
    }

    initChatThreeAtmosphere();

    const MODEL_URLS = {
        galaxy: "/static/models/milky_way_galaxy.glb?v=2",
        blackHole: "/static/models/black_hole.glb?v=3"
    };

    const startButton = document.getElementById("spStartBuilding");
    startButton?.addEventListener("click", () => {
        document.getElementById("spConfigurator")?.scrollIntoView({
            behavior: reducedMotion ? "auto" : "smooth",
            block: "start"
        });
    });

    let renderer;
    let graphicsQuality;
    let scene;
    let camera;
    let spaceRoot;
    let galaxyPivot;
    let blackHolePivot;
    let starField;
    let blackHoleMixer;
    let frame = 0;
    let visible = true;
    // Damped orbit camera: mouse drag rotates, wheel zooms toward the galactic core.
    let orbitTheta = 0;
    let targetOrbitTheta = 0;
    let orbitPhi = Math.PI / 2;
    let targetOrbitPhi = Math.PI / 2;
    let cameraDistance = 22.5;
    let targetCameraDistance = 22.5;
    let pageScrollDive = 0;
    let isOrbitDragging = false;
    let activePointerId = null;
    let lastPointerX = 0;
    let lastPointerY = 0;
    let pointerParallaxX = 0;
    let pointerParallaxY = 0;
    let targetPointerParallaxX = 0;
    let targetPointerParallaxY = 0;
    let resizeObserver;
    let sceneVisibilityObserver;
    let heroDisposed = false;
    let lastFrameTime = 0;
    let lastRenderTime = 0;
    let sceneLightScale = 1;

    const CAMERA_MIN_DISTANCE = 3.1;
    const CAMERA_MAX_DISTANCE = 42;
    const CAMERA_DRAG_SENSITIVITY = 0.006;
    const CAMERA_WHEEL_SENSITIVITY = 0.00135;

    function localizedText(key, fallback) {
        const language = document.documentElement.lang || "en";
        const lookup = window.getTranslation;
        if (typeof lookup !== "function") return fallback;
        return lookup(language, `startProject.${key}`)
            || lookup("en", `startProject.${key}`)
            || fallback;
    }

    const modelLoader = hero.querySelector("#sp3dModelLoader");
    const modelLoaderTitle = hero.querySelector("#sp3dModelLoaderTitle");
    const modelLoaderHint = hero.querySelector("#sp3dModelLoaderHint");
    const modelLoaderRetry = hero.querySelector("#sp3dModelLoaderRetry");
    const modelLoaderCopy = {
        en: {
            loading: "Loading 3D models...",
            loadingHint: "Preparing the live 3D scene. This notice disappears when the models are ready.",
            error: "The 3D models could not be loaded.",
            errorHint: "Check your connection and try loading the scene again.",
            retry: "RETRY"
        },
        hy: {
            loading: "3D մոդելները բեռնվում են...",
            loadingHint: "Պատրաստվում է կենդանի 3D տեսարանը։ Հաղորդագրությունը կանհետանա, երբ մոդելները պատրաստ լինեն։",
            error: "Չհաջողվեց բեռնել 3D մոդելները։",
            errorHint: "Ստուգեք ինտերնետ կապը և կրկին փորձեք բեռնել տեսարանը։",
            retry: "ԿՐԿԻՆ ՓՈՐՁԵԼ"
        },
        ru: {
            loading: "Загрузка 3D-моделей...",
            loadingHint: "Подготавливается 3D-сцена. Сообщение исчезнет, когда модели будут готовы.",
            error: "Не удалось загрузить 3D-модели.",
            errorHint: "Проверьте подключение к интернету и повторите загрузку сцены.",
            retry: "ПОВТОРИТЬ"
        }
    };

    let modelLoaderState = "loading";

    function getModelLoaderCopy() {
        const pageLanguage = (document.documentElement.lang || navigator.language || "en").toLowerCase();
        return modelLoaderCopy[pageLanguage.slice(0, 2)] || modelLoaderCopy.en;
    }

    function renderModelLoaderCopy() {
        if (!modelLoader) return;
        const copy = getModelLoaderCopy();
        const isError = modelLoaderState === "error";
        if (modelLoaderTitle) modelLoaderTitle.textContent = isError ? copy.error : copy.loading;
        if (modelLoaderHint) modelLoaderHint.textContent = isError ? copy.errorHint : copy.loadingHint;
        if (modelLoaderRetry) {
            modelLoaderRetry.textContent = copy.retry;
            modelLoaderRetry.hidden = !isError;
        }
    }

    function setModelLoaderState(state) {
        modelLoaderState = state;
        if (!modelLoader) return;
        renderModelLoaderCopy();
        const isReady = state === "ready";
        modelLoader.classList.toggle("is-error", state === "error");
        modelLoader.classList.toggle("is-hidden", isReady);
        modelLoader.setAttribute("aria-hidden", String(isReady));
    }

    renderModelLoaderCopy();
    if ("MutationObserver" in window) {
        new MutationObserver(renderModelLoaderCopy).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["lang"]
        });
    }
    modelLoaderRetry?.addEventListener("click", () => window.location.reload());

    let currentStatus = null;

    function setStatus(key, fallback, failed = false) {
        currentStatus = { key, fallback, failed };
        if (!status) return;
        status.textContent = localizedText(key, fallback);
        status.classList.toggle("is-error", failed);
        status.classList.toggle("is-ready", !failed);
    }

    function addStarField(tier = graphicsQuality?.tier || (lowPower ? "medium" : "high")) {
        if (starField) {
            scene.remove(starField);
            starField.geometry.dispose();
            starField.material.dispose();
        }
        const count = tier === "high" ? 620 : tier === "medium" ? 260 : 100;
        const positions = new Float32Array(count * 3);
        const colors = new Float32Array(count * 3);

        for (let index = 0; index < count; index += 1) {
            const radius = 13 + Math.random() * 27;
            const azimuth = Math.random() * Math.PI * 2;
            const vertical = (Math.random() - 0.5) * 23;
            positions[index * 3] = Math.cos(azimuth) * radius;
            positions[index * 3 + 1] = vertical;
            positions[index * 3 + 2] = Math.sin(azimuth) * radius * 0.7;

            const tint = Math.random();
            colors[index * 3] = 0.62 + tint * 0.30;
            colors[index * 3 + 1] = 0.70 + tint * 0.24;
            colors[index * 3 + 2] = 0.82 + tint * 0.18;
        }

        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
        geometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));

        const material = new THREE.PointsMaterial({
            size: tier === "low" ? 0.045 : lowPower ? 0.055 : 0.065,
            vertexColors: true,
            transparent: true,
            opacity: 0.64,
            sizeAttenuation: true,
            depthWrite: false
        });

        starField = new THREE.Points(geometry, material);
        starField.name = "KNOWME_Background_Stars";
        starField.userData.qualityTier = tier;
        scene.add(starField);
    }

    function normalizeModel(model, targetDiameter) {
        // Keep the source GLB's own node transforms. Both supplied assets already
        // carry their correct Sketchfab axis conversion. Adding another -90deg
        // rotation turns the accretion disc face-on; leaving the root untouched
        // presents the galaxy and black-hole disc in their natural side orientation.
        model.rotation.set(0, 0, 0);
        model.updateMatrixWorld(true);

        const bounds = new THREE.Box3().setFromObject(model);
        if (bounds.isEmpty()) {
            throw new Error("The GLB model contains no visible geometry");
        }

        const center = bounds.getCenter(new THREE.Vector3());
        const size = bounds.getSize(new THREE.Vector3());
        const largestDimension = Math.max(size.x, size.y, size.z);
        if (!Number.isFinite(largestDimension) || largestDimension <= 0) {
            throw new Error("The GLB model has invalid dimensions");
        }

        const fitScale = targetDiameter / largestDimension;
        model.scale.setScalar(fitScale);
        model.position.set(
            -center.x * fitScale,
            -center.y * fitScale,
            -center.z * fitScale
        );
        model.updateMatrixWorld(true);

        model.traverse((object) => {
            if (object.isPoints) {
                // The Milky Way asset is an authored 160k-point GLB. Keep its
                // original positions, vertex colors and GLTF PointsMaterial.
                // glTF specifies one-pixel points; do not replace them with a
                // custom oversized additive shader or invent additional geometry.
                const materials = Array.isArray(object.material) ? object.material : [object.material];
                const pointAttribute = object.geometry?.attributes?.position;
                const pointCount = object.geometry?.index?.count || pointAttribute?.count || 0;
                if (pointCount > 0) object.userData.knowmeOriginalPointCount = pointCount;
                materials.filter(Boolean).forEach((material) => {
                    if (material.isPointsMaterial) {
                        material.size = 1.0;
                        material.sizeAttenuation = false;
                        material.depthWrite = false;
                        material.needsUpdate = true;
                    }
                });
                object.renderOrder = 1;
                object.frustumCulled = true;
            }

            if (object.isMesh) {
                object.frustumCulled = true;
                object.renderOrder = 10;

                const materials = Array.isArray(object.material) ? object.material : [object.material];
                materials.filter(Boolean).forEach((material) => {
                    material.depthTest = true;

                    if (material.name === "EventHorizon") {
                        // Keep the event horizon opaque so the galaxy cannot show
                        // through the black centre. DoubleSide also protects the
                        // silhouette from winding differences in exported assets.
                        material.transparent = false;
                        material.opacity = 1;
                        material.depthWrite = true;
                        material.side = THREE.DoubleSide;
                    } else if (material.name === "AccretionDisk_Emissive") {
                        // Retain the GLB's emissive texture and original alpha mode.
                        material.transparent = true;
                        material.depthWrite = false;
                    } else if (material.name === "PhotonRing") {
                        material.depthWrite = true;
                        material.side = THREE.DoubleSide;
                    }

                    material.needsUpdate = true;
                });
            }
        });

        return { scale: fitScale, size, center };
    }

    function disposeThreeObject(rootObject) {
        if (!rootObject?.traverse) return;
        const geometries = new Set();
        const materials = new Set();
        const textures = new Set();
        rootObject.traverse((object) => {
            if (object.geometry) geometries.add(object.geometry);
            const list = Array.isArray(object.material) ? object.material : [object.material];
            list.filter(Boolean).forEach((material) => {
                materials.add(material);
                Object.values(material).forEach((value) => {
                    if (value?.isTexture) textures.add(value);
                });
            });
        });
        geometries.forEach((geometry) => geometry.dispose());
        materials.forEach((material) => material.dispose?.());
        textures.forEach((texture) => texture.dispose());
    }

    const orbitTracks = [];

    function applyBuilderQuality(tier) {
        sceneLightScale = tier === "low" ? 0.72 : tier === "medium" ? 0.88 : 1;
        if (starField && starField.userData.qualityTier !== tier) addStarField(tier);
        if (starField?.material) starField.material.opacity = tier === "low" ? 0.22 : tier === "medium" ? 0.44 : 0.64;
        galaxyPivot?.traverse((object) => {
            const totalPoints = Number(object.userData?.knowmeOriginalPointCount) || 0;
            if (!object.isPoints || !totalPoints) return;
            const ratio = tier === "low" ? 0.62 : tier === "medium" ? 0.84 : 1;
            object.geometry.setDrawRange(0, Math.max(1, Math.floor(totalPoints * ratio)));
        });
        orbitTracks.forEach((track, index) => {
            track.orbit.visible = tier !== "low" || index === 0;
            if (track.geometryTier !== tier) {
                const radialSegments = tier === "high" ? 220 : tier === "medium" ? 88 : 48;
                const tubularSegments = tier === "high" ? 6 : tier === "medium" ? 4 : 3;
                const oldRing = track.ring.geometry;
                track.ring.geometry = new THREE.TorusGeometry(track.radius, 0.009, tubularSegments, radialSegments);
                oldRing.dispose();
                const oldPlanet = track.planet.geometry;
                track.planet.geometry = new THREE.SphereGeometry(track.planetSize,
                    tier === "high" ? 22 : tier === "medium" ? 12 : 8,
                    tier === "high" ? 16 : tier === "medium" ? 10 : 6);
                oldPlanet.dispose();
                track.geometryTier = tier;
            }
        });
    }

    function addOrbitalGuides() {
        // Fine, restrained navigation rings add motion around the supplied GLBs
        // without replacing or obscuring any part of either source model.
        const guideRoot = new THREE.Group();
        guideRoot.name = "KNOWME_Animated_Orbital_Guides";

        const tracks = [
            { radius: 7.5, color: 0x55aaff, planetColor: 0x5caeff, opacity: 0.24, speed: 0.024, phase: 0.2, tiltX: 0.17, tiltY: 0.11, tiltZ: -0.13, planetSize: 0.115 },
            { radius: 8.7, color: 0xf05b71, planetColor: 0xff6b78, opacity: 0.18, speed: -0.018, phase: 1.7, tiltX: -0.23, tiltY: -0.15, tiltZ: 0.19, planetSize: 0.105 },
            { radius: 6.55, color: 0xb8d8ff, planetColor: 0xd7e8ff, opacity: 0.16, speed: 0.014, phase: 2.9, tiltX: 0.31, tiltY: 0.22, tiltZ: 0.08, planetSize: 0.095 }
        ];

        const qualityTier = graphicsQuality?.tier || (lowPower ? "medium" : "high");
        tracks.forEach((config, index) => {
            const orbit = new THREE.Group();
            orbit.name = `KNOWME_Orbital_Track_${index + 1}`;
            orbit.rotation.set(config.tiltX, config.tiltY, config.tiltZ);

            const ringGeometry = new THREE.TorusGeometry(
                config.radius, 0.009,
                qualityTier === "high" ? 6 : qualityTier === "medium" ? 4 : 3,
                qualityTier === "high" ? 220 : qualityTier === "medium" ? 88 : 48
            );
            const ringMaterial = new THREE.MeshBasicMaterial({
                color: config.color,
                transparent: true,
                opacity: config.opacity,
                depthTest: true,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false
            });
            const ring = new THREE.Mesh(ringGeometry, ringMaterial);
            ring.rotation.x = Math.PI / 2;
            ring.renderOrder = 3;
            orbit.add(ring);

            // A small physical planet now travels along each orbital guide.
            // The orbit group carries the planet around the black hole at a slow pace.
            const planetSystem = new THREE.Group();
            planetSystem.name = `KNOWME_Orbiting_Planet_${index + 1}`;
            planetSystem.position.set(config.radius, 0, 0);

            const planetMaterial = new THREE.MeshStandardMaterial({
                color: config.planetColor,
                emissive: config.color,
                emissiveIntensity: 0.34,
                metalness: 0.52,
                roughness: 0.3,
                transparent: false
            });
            const planet = new THREE.Mesh(
                new THREE.SphereGeometry(config.planetSize,
                    qualityTier === "high" ? 22 : qualityTier === "medium" ? 12 : 8,
                    qualityTier === "high" ? 16 : qualityTier === "medium" ? 10 : 6),
                planetMaterial
            );
            planet.name = `KNOWME_Planet_Body_${index + 1}`;
            planet.castShadow = false;
            planet.receiveShadow = false;
            planet.renderOrder = 5;
            planetSystem.add(planet);

            const auraMaterial = new THREE.MeshBasicMaterial({
                color: config.color,
                transparent: true,
                opacity: 0.13,
                depthWrite: false,
                blending: THREE.AdditiveBlending,
                toneMapped: false
            });
            const aura = new THREE.Mesh(
                new THREE.SphereGeometry(config.planetSize * 1.72, lowPower ? 10 : 16, lowPower ? 8 : 12),
                auraMaterial
            );
            aura.name = `KNOWME_Planet_Aura_${index + 1}`;
            aura.renderOrder = 4;
            planetSystem.add(aura);

            const satellitePivot = new THREE.Group();
            satellitePivot.name = `KNOWME_Planet_Satellite_Orbit_${index + 1}`;
            const satelliteMaterial = new THREE.MeshStandardMaterial({
                color: 0xe7f2ff,
                emissive: config.color,
                emissiveIntensity: 0.55,
                metalness: 0.35,
                roughness: 0.25
            });
            const satellite = new THREE.Mesh(
                new THREE.SphereGeometry(config.planetSize * 0.24, 12, 10),
                satelliteMaterial
            );
            satellite.position.set(config.planetSize * 2.05, config.planetSize * 0.32, 0);
            satellite.name = `KNOWME_Planet_Moon_${index + 1}`;
            satellitePivot.add(satellite);
            planetSystem.add(satellitePivot);

            // A faint ring around each planet helps the eye track its motion
            // without turning the guide into a bright arcade-style effect.
            const planetRing = new THREE.Mesh(
                new THREE.TorusGeometry(config.planetSize * 1.42, 0.006, 4, lowPower ? 22 : 44),
                new THREE.MeshBasicMaterial({
                    color: config.color,
                    transparent: true,
                    opacity: 0.46,
                    depthWrite: false,
                    blending: THREE.AdditiveBlending,
                    toneMapped: false
                })
            );
            planetRing.rotation.x = Math.PI / 2.65;
            planetRing.rotation.y = 0.28 + index * 0.2;
            planetSystem.add(planetRing);
            orbit.add(planetSystem);

            guideRoot.add(orbit);
            orbitTracks.push({
                orbit,
                ring,
                radius: config.radius,
                ringMaterial,
                planetMaterial,
                auraMaterial,
                planet,
                planetSize: config.planetSize,
                geometryTier: qualityTier,
                satellitePivot,
                speed: config.speed,
                phase: config.phase,
                opacity: config.opacity,
                tiltX: config.tiltX,
                tiltY: config.tiltY,
                tiltZ: config.tiltZ
            });
        });

        spaceRoot.add(guideRoot);
    }

    function buildFallbackCore() {
        const fallback = new THREE.Group();
        const sphere = new THREE.Mesh(
            new THREE.IcosahedronGeometry(1.35, 2),
            new THREE.MeshBasicMaterial({
                color: 0x9bb9e5,
                wireframe: true,
                transparent: true,
                opacity: 0.23
            })
        );
        const inner = new THREE.Mesh(
            new THREE.SphereGeometry(0.72, 32, 24),
            new THREE.MeshBasicMaterial({
                color: 0x0b1425,
                transparent: true,
                opacity: 0.72
            })
        );
        fallback.add(sphere, inner);
        fallback.name = "KNOWME_3D_Fallback";
        spaceRoot.add(fallback);
        return fallback;
    }

    async function loadSpaceModels() {
        const loader = new GLTFLoader();
        const results = await Promise.allSettled([
            loader.loadAsync(MODEL_URLS.galaxy),
            loader.loadAsync(MODEL_URLS.blackHole)
        ]);
        if (heroDisposed) {
            results.forEach((result) => {
                if (result.status === "fulfilled") disposeThreeObject(result.value.scene);
            });
            return;
        }

        const galaxyResult = results[0];
        const blackHoleResult = results[1];
        let loadedCount = 0;

        if (galaxyResult.status === "fulfilled") {
            const galaxy = galaxyResult.value.scene;
            // Preserve the GLB's native node transforms: the galaxy disc remains
            // horizontal and is viewed from its edge at the initial camera angle.
            normalizeModel(galaxy, 12.8);
            galaxyPivot = new THREE.Group();
            galaxyPivot.name = "KNOWME_Milky_Way_Pivot";
            galaxyPivot.add(galaxy);
            spaceRoot.add(galaxyPivot);
            applyBuilderQuality(graphicsQuality?.tier || (lowPower ? "medium" : "high"));
            loadedCount += 1;
        } else {
            console.error("[KNOWME Builder] Milky Way model failed to load:", galaxyResult.reason);
        }

        if (blackHoleResult.status === "fulfilled") {
            const blackHole = blackHoleResult.value.scene;
            normalizeModel(blackHole, 3.75);
            blackHolePivot = new THREE.Group();
            blackHolePivot.name = "KNOWME_Black_Hole_Pivot";
            blackHolePivot.add(blackHole);
            blackHolePivot.renderOrder = 10;
            spaceRoot.add(blackHolePivot);

            if (blackHoleResult.value.animations?.length) {
                blackHoleMixer = new THREE.AnimationMixer(blackHole);
                const diskRotation = blackHoleMixer.clipAction(blackHoleResult.value.animations[0]);
                diskRotation.setEffectiveTimeScale(1.22);
                diskRotation.play();
            }
            loadedCount += 1;
        } else {
            console.error("[KNOWME Builder] Black hole model failed to load:", blackHoleResult.reason);
        }

        if (loadedCount === 2) {
            setStatus("heroReady", "MILKY WAY + BLACK HOLE · 3D READY");
        } else if (loadedCount === 1) {
            setStatus("heroPartial", "PARTIAL 3D LOAD · CHECK MODEL ASSETS", true);
        } else {
            buildFallbackCore();
            setStatus("heroFallback", "3D MODELS UNAVAILABLE · FALLBACK SCENE", true);
        }

        if (renderer && camera) renderer.render(scene, camera);
        // Hide the notice only after both GLB assets have been added and the scene renders.
        setModelLoaderState(loadedCount === 2 ? "ready" : "error");
    }

    function initScene() {
        if (!canvas || !window.WebGLRenderingContext) {
            setStatus("heroFallback", "3D PREVIEW NOT AVAILABLE · STATIC FALLBACK", true);
            setModelLoaderState("error");
            hero.classList.add("sp3d-fallback");
            return;
        }

        try {
            renderer = new THREE.WebGLRenderer({
                canvas,
                alpha: true,
                antialias: !lowPower,
                powerPreference: lowPower ? "low-power" : "high-performance",
                stencil: false,
                depth: true
            });
            graphicsQuality = window.KnowmeGraphicsQuality?.create(renderer, {
                onChange: applyBuilderQuality
            });
        } catch (error) {
            console.warn("[KNOWME Builder] WebGL renderer unavailable:", error?.name || "Error");
            setStatus("heroFallback", "3D PREVIEW NOT AVAILABLE · STATIC FALLBACK", true);
            setModelLoaderState("error");
            hero.classList.add("sp3d-fallback");
            return;
        }

        if (!graphicsQuality) {
            renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, veryLowPower ? 0.78 : (lowPower ? 0.92 : 1.3)));
        }
        sceneLightScale = graphicsQuality?.tier === "low" ? 0.72 : graphicsQuality?.tier === "medium" ? 0.88 : 1;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 0.92;
        renderer.setClearColor(0x03060c, 0);

        scene = new THREE.Scene();
        scene.fog = new THREE.Fog(0x050810, 24, 54);
        camera = new THREE.PerspectiveCamera(40, 1, 0.08, 120);
        cameraDistance = targetCameraDistance = lowPower ? 25 : 22.5;
        orbitTheta = targetOrbitTheta = 0.16;
        orbitPhi = targetOrbitPhi = 1.39;

        const updateCameraPosition = (smooth = true, deltaSeconds = 1 / 60) => {
            const damping = smooth ? 1 - Math.exp(-deltaSeconds * 10) : 1;
            orbitTheta += (targetOrbitTheta - orbitTheta) * damping;
            orbitPhi += (targetOrbitPhi - orbitPhi) * damping;
            cameraDistance += (targetCameraDistance - cameraDistance) * damping;

            // Normal page scrolling through the hero adds a gentle forward dive.
            const effectiveDistance = THREE.MathUtils.clamp(
                cameraDistance - pageScrollDive,
                CAMERA_MIN_DISTANCE,
                CAMERA_MAX_DISTANCE
            );
            const sinPhi = Math.sin(orbitPhi);
            camera.position.set(
                effectiveDistance * sinPhi * Math.sin(orbitTheta),
                effectiveDistance * Math.cos(orbitPhi),
                effectiveDistance * sinPhi * Math.cos(orbitTheta)
            );
            // Very small eased parallax adds depth on hover without replacing orbit controls.
            camera.position.x += pointerParallaxX * 0.34;
            camera.position.y += pointerParallaxY * 0.22;
            camera.lookAt(0, 0, 0);
        };

        const renderAfterInteraction = () => {
            updateCameraPosition(false);
            if (reducedMotion && renderer) renderer.render(scene, camera);
        };

        spaceRoot = new THREE.Group();
        spaceRoot.name = "KNOWME_Galactic_System";
        scene.add(spaceRoot);
        addOrbitalGuides();

        scene.add(new THREE.HemisphereLight(0xc6d9ff, 0x090d18, 1.08));
        scene.add(new THREE.AmbientLight(0x526b91, 0.68));

        const keyLight = new THREE.DirectionalLight(0xe7efff, 2.25);
        keyLight.position.set(-5, 7, 9);
        scene.add(keyLight);

        const redLight = new THREE.PointLight(0xff334f, 8.5, 18, 2);
        redLight.position.set(-5.2, -1.5, 3.5);
        scene.add(redLight);

        const blueLight = new THREE.PointLight(0x367eff, 10.5, 20, 2);
        blueLight.position.set(5.1, 2.2, 4.2);
        scene.add(blueLight);

        if (!lowPower && graphicsQuality?.tier === "high") {
            try {
                const pmrem = new THREE.PMREMGenerator(renderer);
                const room = new RoomEnvironment();
                const environment = pmrem.fromScene(room, 0.04).texture;
                scene.environment = environment;
                room.dispose?.();
                pmrem.dispose();
            } catch (error) {
                console.info("[KNOWME Builder] Environment map fallback:", error?.name || "Error");
            }
        }

        addStarField();
        setStatus("heroLoading", "LOADING MILKY WAY + BLACK HOLE MODELS");

        const resize = () => {
            const bounds = hero.getBoundingClientRect();
            const width = Math.max(1, Math.floor(bounds.width));
            const height = Math.max(1, Math.floor(bounds.height));
            if (graphicsQuality) graphicsQuality.refreshResolution();
            else renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            updateCameraPosition(false);
            if (visible && !document.hidden) renderer.render(scene, camera);
        };

        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(hero);
        window.addEventListener("resize", resize, { passive: true });
        resize();

        const interactiveTarget = (target) => Boolean(
            target?.closest?.("a, button, input, textarea, select, label")
        );

        const onPointerDown = (event) => {
            const isTouchPointer = event.pointerType === "touch";
            if ((!isTouchPointer && event.button !== 0) || interactiveTarget(event.target)) return;
            isOrbitDragging = true;
            targetPointerParallaxX = 0;
            targetPointerParallaxY = 0;
            activePointerId = event.pointerId;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;
            hero.classList.add("is-orbiting");
            if (isTouchPointer) hero.classList.add("is-touch-orbiting");
            try { hero.setPointerCapture(event.pointerId); } catch { /* optional */ }
            if (!isTouchPointer) event.preventDefault();
        };

        const onPointerMove = (event) => {
            if (!isOrbitDragging || event.pointerId !== activePointerId) {
                if (event.pointerType !== "touch") {
                    const bounds = hero.getBoundingClientRect();
                    const normalizedX = ((event.clientX - bounds.left) / Math.max(1, bounds.width) - 0.5) * 2;
                    const normalizedY = ((event.clientY - bounds.top) / Math.max(1, bounds.height) - 0.5) * 2;
                    targetPointerParallaxX = THREE.MathUtils.clamp(normalizedX, -1, 1);
                    targetPointerParallaxY = THREE.MathUtils.clamp(normalizedY, -1, 1);
                }
                return;
            }
            const deltaX = event.clientX - lastPointerX;
            const deltaY = event.clientY - lastPointerY;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;

            const isTouchPointer = event.pointerType === "touch";
            // Touch: horizontal swipes orbit the scene while vertical movement remains
            // available to the browser for normal page scrolling.
            targetOrbitTheta -= deltaX * CAMERA_DRAG_SENSITIVITY * (isTouchPointer ? 1.18 : 1);
            if (!isTouchPointer) {
                targetOrbitPhi = THREE.MathUtils.clamp(
                    targetOrbitPhi + deltaY * CAMERA_DRAG_SENSITIVITY,
                    0.13,
                    Math.PI - 0.13
                );
                event.preventDefault();
            }
            if (reducedMotion) renderAfterInteraction();
        };

        const finishOrbitDrag = (event) => {
            if (!isOrbitDragging || (event && event.pointerId !== activePointerId)) return;
            isOrbitDragging = false;
            activePointerId = null;
            hero.classList.remove("is-orbiting", "is-touch-orbiting");
        };

        hero.addEventListener("pointerdown", onPointerDown);
        hero.addEventListener("pointermove", onPointerMove);
        hero.addEventListener("pointerup", finishOrbitDrag);
        hero.addEventListener("pointercancel", finishOrbitDrag);
        hero.addEventListener("lostpointercapture", finishOrbitDrag);
        hero.addEventListener("pointerleave", () => {
            targetPointerParallaxX = 0;
            targetPointerParallaxY = 0;
        }, { passive: true });

        const onWheel = (event) => {
            // Scroll up (negative deltaY) moves closer; scroll down moves farther.
            // Hold Shift to pass the wheel through to normal page scrolling.
            if (event.shiftKey || event.ctrlKey || event.altKey) return;

            const nextDistance = THREE.MathUtils.clamp(
                targetCameraDistance * Math.exp(event.deltaY * CAMERA_WHEEL_SENSITIVITY),
                CAMERA_MIN_DISTANCE,
                CAMERA_MAX_DISTANCE
            );
            const hitZoomLimit = Math.abs(nextDistance - targetCameraDistance) < 0.001;
            if (hitZoomLimit) return; // At the limit, continue scrolling the page.

            targetCameraDistance = nextDistance;
            event.preventDefault();
            if (reducedMotion) renderAfterInteraction();
        };
        hero.addEventListener("wheel", onWheel, { passive: false });

        const resetCameraButton = document.getElementById("sp3dResetView");
        const zoomInButton = document.getElementById("sp3dZoomIn");
        const zoomOutButton = document.getElementById("sp3dZoomOut");
        const diveInButton = document.getElementById("sp3dDiveIn");

        const setCameraDistance = (distance) => {
            targetCameraDistance = THREE.MathUtils.clamp(
                distance,
                CAMERA_MIN_DISTANCE,
                CAMERA_MAX_DISTANCE
            );
            if (reducedMotion) renderAfterInteraction();
        };

        zoomInButton?.addEventListener("click", () => {
            setCameraDistance(targetCameraDistance * 0.82);
        });
        zoomOutButton?.addEventListener("click", () => {
            setCameraDistance(targetCameraDistance * 1.22);
        });
        diveInButton?.addEventListener("click", () => {
            // A guided close-up stop: close enough to study the accretion disk,
            // while keeping the black-hole silhouette in the camera frame.
            targetOrbitTheta = 0.08;
            targetOrbitPhi = 1.47;
            setCameraDistance(6.8);
        });
        resetCameraButton?.addEventListener("click", () => {
            targetOrbitTheta = 0.16;
            targetOrbitPhi = 1.39;
            setCameraDistance(lowPower ? 25 : 22.5);
        });

        const onScroll = () => {
            const bounds = hero.getBoundingClientRect();
            const progress = THREE.MathUtils.clamp(-bounds.top / Math.max(1, bounds.height * 0.75), 0, 1);
            pageScrollDive = -progress * 2.8;
            hero.style.setProperty("--sp3d-scroll-progress", progress.toFixed(3));
            canvas.style.opacity = (1 - progress * 0.12).toFixed(3);
            canvas.style.transform = `scale(${(1 + progress * 0.035).toFixed(3)})`;
            if (reducedMotion) renderAfterInteraction();
        };
        window.addEventListener("scroll", onScroll, { passive: true });
        onScroll();

        sceneVisibilityObserver = new IntersectionObserver((entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
            if (visible) {
                if (!reducedMotion && !document.hidden && !frame) animate();
            } else {
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
                lastFrameTime = 0;
                lastRenderTime = 0;
            }
        }, { threshold: 0.01 });
        sceneVisibilityObserver.observe(hero);

        window.addEventListener("pagehide", () => {
            if (heroDisposed) return;
            heroDisposed = true;
            if (frame) cancelAnimationFrame(frame);
            frame = 0;
            resizeObserver?.disconnect();
            sceneVisibilityObserver?.disconnect();
            window.removeEventListener("resize", resize);
            if (scene?.environment?.isTexture) scene.environment.dispose();
            disposeThreeObject(scene);
            renderer?.dispose();
        }, { once: true });

        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
                lastFrameTime = 0;
                lastRenderTime = 0;
            } else if (visible && !reducedMotion && !frame) {
                animate();
            }
        });

        loadSpaceModels().catch((error) => {
            console.error("[KNOWME Builder] 3D model setup failed:", error?.name || "Error");
            if (!spaceRoot.children.length) buildFallbackCore();
            setStatus("heroFallback", "3D MODELS UNAVAILABLE · FALLBACK SCENE", true);
            if (renderer && camera) renderer.render(scene, camera);
            setModelLoaderState("error");
        });

        applyBuilderQuality(graphicsQuality?.tier || (lowPower ? "medium" : "high"));
        if (!reducedMotion) animate();
        else renderer.render(scene, camera);

        function animate() {
            if (frame || !renderer || !visible || document.hidden) return;
            const tick = (now) => {
                frame = 0;
                if (!visible || document.hidden) return;

                const frameInterval = graphicsQuality?.frameIntervalMs || 0;
                if (frameInterval && lastRenderTime && now - lastRenderTime < frameInterval) {
                    frame = requestAnimationFrame(tick);
                    return;
                }
                const frameTime = lastRenderTime ? now - lastRenderTime : 1000 / 60;
                const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : frameTime / 1000;
                lastFrameTime = now;
                lastRenderTime = now;

                const time = now * 0.001;

                // Ease the hover offset so the galaxy responds like a camera with mass.
                const pointerEase = 1 - Math.exp(-delta * 2.1);
                pointerParallaxX += (targetPointerParallaxX - pointerParallaxX) * pointerEase;
                pointerParallaxY += (targetPointerParallaxY - pointerParallaxY) * pointerEase;

                if (spaceRoot) spaceRoot.position.y = Math.sin(time * 0.28) * 0.035;
                if (galaxyPivot) galaxyPivot.rotation.y = time * 0.026;
                if (blackHolePivot) blackHolePivot.rotation.y = -time * 0.009;
                if (blackHoleMixer) blackHoleMixer.update(delta);
                redLight.intensity = (8.1 + Math.sin(time * 0.34) * 0.36) * sceneLightScale;
                blueLight.intensity = (9.9 + Math.cos(time * 0.29 + 0.8) * 0.48) * sceneLightScale;

                for (let index = 0; index < orbitTracks.length; index += 1) {
                    const track = orbitTracks[index];
                    // Each ring and planet move together on a slow orbital path.
                    track.orbit.rotation.y = track.tiltY + time * track.speed;
                    track.orbit.rotation.x = track.tiltX + Math.sin(time * 0.10 + track.phase) * 0.012;
                    track.orbit.rotation.z = track.tiltZ + Math.cos(time * 0.085 + track.phase) * 0.01;
                    const pulse = 0.88 + Math.sin(time * 0.42 + track.phase) * 0.12;
                    track.ringMaterial.opacity = track.opacity * pulse;
                    track.planetMaterial.emissiveIntensity = 0.25 + pulse * 0.18;
                    track.auraMaterial.opacity = 0.09 + pulse * 0.07;
                    track.planet.rotation.y = time * (0.34 + index * 0.07) + track.phase;
                    track.planet.rotation.x = Math.sin(time * 0.18 + track.phase) * 0.12;
                    track.satellitePivot.rotation.y = time * (0.58 + index * 0.08) + track.phase;
                }
                if (starField) starField.rotation.y = time * 0.004;

                updateCameraPosition(true, delta);

                if (graphicsQuality) graphicsQuality.render(scene, camera, frameTime, now);
                else renderer.render(scene, camera);
                frame = requestAnimationFrame(tick);
            };
            frame = requestAnimationFrame(tick);
        }
    }

    try {
        initScene();
    } catch (error) {
        console.error("[KNOWME Builder] 3D scene initialization failed:", error?.name || "Error");
        setStatus("heroFallback", "3D PREVIEW NOT AVAILABLE · STATIC FALLBACK", true);
        setModelLoaderState("error");
        hero.classList.add("sp3d-fallback");
    }

    // ---------- Live HTML/CSS website preview ----------
    const preview = document.getElementById("spPreviewScreen");
    const previewUrl = document.getElementById("spPreviewUrl");
    const previewBrand = document.getElementById("spPreviewBrand");
    const previewHeading = document.getElementById("spPreviewHeadingText");
    const previewDescription = document.getElementById("spPreviewDescription");
    const previewEyebrow = document.getElementById("spPreviewEyebrow");
    const previewSectionName = document.getElementById("spPreviewSectionName");
    const previewStyle = document.getElementById("spPreviewStyle");
    const topDomain = document.getElementById("spTopDomain");
    const topType = document.getElementById("spTopType");
    const topStyle = document.getElementById("spTopStyle");
    const topSecurity = document.getElementById("spTopSecurity");
    const topProgress = document.getElementById("spTopProgress");
    const companyInput = form.elements.company;

    const typeContent = {
        business: ["BUSINESS / DIGITAL PRESENCE", "Your business, made unmistakable.", "A professional digital home built to explain your value and convert visitors.", "OUR SERVICES"],
        portfolio: ["PORTFOLIO / SELECTED WORK", "Work that speaks for itself.", "A clear, expressive space for your projects, skills and professional story.", "SELECTED PROJECTS"],
        ecommerce: ["COMMERCE / ONLINE STORE", "Make every product discoverable.", "A considered shopping experience with clear product stories and a direct path to purchase.", "FEATURED PRODUCTS"],
        landing: ["LANDING PAGE / ONE CLEAR GOAL", "One page. One clear action.", "A focused experience designed around your most important message and conversion goal.", "WHY CHOOSE US"],
        webapp: ["WEB APPLICATION / PRODUCT UI", "A system designed around people.", "A functional interface for your users, workflows and data-driven product.", "PRODUCT CAPABILITIES"],
        other: ["CUSTOM / YOUR IDEA", "A digital experience shaped around you.", "Start with the idea. Define the right structure together with KNOWME Studio.", "PROJECT HIGHLIGHTS"]
    };

    function selectedValue(name, fallback = "") {
        const input = form.querySelector(`input[name="${name}"]:checked`);
        return input ? input.value : fallback;
    }

    function selectedLabel(name, fallback) {
        const input = form.querySelector(`input[name="${name}"]:checked`);
        if (!input) return fallback;
        const label = input.closest("label");
        const textNode = label?.querySelector("strong, span[data-i18n]");
        return (textNode?.textContent || label?.textContent || input.value).replace(/\s+/g, " ").trim();
    }

    function updatePreview() {
        if (!preview) return;
        const type = selectedValue("website_type", "business");
        const style = selectedValue("design_style", "modern");
        const layout = selectedValue("layout_style", "balanced");
        const font = selectedValue("font_style", "modern");
        const motion = selectedValue("animation_level", "subtle");
        const primary = form.elements.primary_color?.value || "#ef4444";
        const secondary = form.elements.secondary_color?.value || "#006eff";
        const domain = form.elements.preferred_domain?.value.trim() || "your-domain.com";
        const [eyebrow, heading, description, section] = typeContent[type] || typeContent.other;
        const styleName = selectedLabel("design_style", "Modern");
        const layoutName = selectedLabel("layout_style", "Balanced");
        const selectedSecurity = form.querySelectorAll('input[name="security_requirements"]:checked').length;
        const company = companyInput?.value.trim();

        preview.dataset.style = style;
        preview.dataset.layout = layout;
        preview.dataset.font = font;
        preview.dataset.motion = motion;
        preview.style.setProperty("--sp-preview-primary", primary);
        preview.style.setProperty("--sp-preview-secondary", secondary);
        if (previewUrl) previewUrl.textContent = domain;
        if (topDomain) topDomain.textContent = domain;
        if (topType) topType.textContent = selectedLabel("website_type", "—");
        if (topStyle) topStyle.textContent = styleName || "—";
        if (topSecurity) {
            const securityWord = selectedSecurity
                ? localizedText("securityExtra", "EXTRA")
                : localizedText("securityBaselineShort", "BASELINE");
            topSecurity.textContent = selectedSecurity ? `${selectedSecurity} ${securityWord}` : securityWord;
        }
        if (previewBrand) previewBrand.firstChild.textContent = (company || "YOUR BRAND").slice(0, 22).toUpperCase();
        if (previewHeading) previewHeading.textContent = heading;
        if (previewDescription) previewDescription.textContent = description;
        if (previewEyebrow) previewEyebrow.textContent = eyebrow;
        if (previewSectionName) previewSectionName.textContent = section;
        if (previewStyle) previewStyle.textContent = `${styleName.toUpperCase()} / ${layoutName.toUpperCase()}`;
    }

    function updateProgress() {
        const indicators = Array.from(form.querySelectorAll("[data-step-indicator]"));
        const activeIndex = Math.max(0, indicators.findIndex((indicator) => indicator.classList.contains("is-active")));
        if (topProgress) topProgress.style.width = `${((activeIndex + 1) / Math.max(1, indicators.length)) * 100}%`;
    }

    const stepObserver = new MutationObserver(updateProgress);
    form.querySelectorAll("[data-step-indicator]").forEach((indicator) => {
        stepObserver.observe(indicator, { attributes: true, attributeFilter: ["class"] });
    });

    const deviceButtons = Array.from(document.querySelectorAll("[data-sp-preview-device]"));
    const livePreview = document.querySelector(".sp-live-preview");
    const previewScreen = document.getElementById("spPreviewScreen");
    const setPreviewDeviceMode = (rawDevice) => {
        if (!livePreview) return;
        const device = ["desktop", "tablet", "mobile"].includes(rawDevice) ? rawDevice : "desktop";
        livePreview.dataset.previewDevice = device;
        livePreview.classList.toggle("is-desktop", device === "desktop");
        livePreview.classList.toggle("is-tablet", device === "tablet");
        livePreview.classList.toggle("is-mobile", device === "mobile");
        if (previewScreen) previewScreen.dataset.previewDevice = device;
        deviceButtons.forEach((item) => {
            const active = item.dataset.spPreviewDevice === device;
            item.classList.toggle("is-active", active);
            item.setAttribute("aria-pressed", String(active));
        });
    };
    deviceButtons.forEach((button) => {
        button.addEventListener("click", () => setPreviewDeviceMode(button.dataset.spPreviewDevice));
    });
    if (livePreview) setPreviewDeviceMode(livePreview.dataset.previewDevice || "desktop");

    form.addEventListener("input", () => {
        updatePreview();
        updateProgress();
    });
    form.addEventListener("change", () => {
        updatePreview();
        updateProgress();
    });
    document.addEventListener("knowme:languagechange", () => {
        updatePreview();
        if (currentStatus) setStatus(currentStatus.key, currentStatus.fallback, currentStatus.failed);
    });
    updatePreview();
    updateProgress();
})();

/* ===== Safe AI Website Builder ===== */
/* KNOWME Studio — safe AI Website Builder
   AI returns a validated design specification. The browser never executes model code. */
(() => {
    "use strict";

    const root = document.getElementById("spAiBuilder");
    const projectForm = document.getElementById("startProjectForm");
    if (!root || !projectForm) return;

    const routePage = root.closest(".start-project-page");
    // This is a separate IIFE from the Three.js hero scene above. Keep its own
    // reduced-motion and device-performance flags instead of referencing locals
    // that are scoped to the first IIFE.
    const builderReducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const builderHardwareCores = Math.max(0, Number(navigator.hardwareConcurrency) || 0);
    const builderDeviceMemory = Math.max(0, Number(navigator.deviceMemory) || 0);
    const builderLowPower = (builderHardwareCores > 0 && builderHardwareCores <= 4)
        || (builderDeviceMemory > 0 && builderDeviceMemory <= 4);

    // Keep route content usable even though the legacy multi-step wizard is absent.
    // This page owns its own reveal observer instead of relying on script.js wizard code.
    function initRouteReveal() {
        if (!routePage) return;
        const items = Array.from(routePage.querySelectorAll(".sp-reveal"));
        if (!items.length) return;

        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        if (reducedMotion || !("IntersectionObserver" in window)) {
            items.forEach((item) => item.classList.add("is-revealed"));
            return;
        }

        const observer = new IntersectionObserver((entries) => {
            entries.forEach((entry) => {
                if (!entry.isIntersecting) return;
                entry.target.classList.add("is-revealed");
                observer.unobserve(entry.target);
            });
        }, { threshold: 0.06, rootMargin: "0px 0px -6% 0px" });

        // CSS hides unrevealed items only after this flag is added. If this script
        // fails or is blocked, the stylesheet leaves every section visible.
        routePage.classList.add("sp-reveal-ready");
        items.forEach((item) => observer.observe(item));

        window.addEventListener("pagehide", () => observer.disconnect(), { once: true });
    }

    initRouteReveal();


    const assistantUrl = root.dataset.assistantUrl;
    const imageUrl = root.dataset.imageUrl;
    const csrfToken = document.querySelector('meta[name="csrf-token"]')?.content || "";

    const modelSelect = document.getElementById("spAiModelSelect");
    const actionModeSelect = document.getElementById("spAiActionMode");
    const internalAgentSelect = document.getElementById("spAiInternalAgentSelect");
    const messagesNode = document.getElementById("spAiMessages");
    const chatForm = document.getElementById("spAiChatForm");
    const chatInput = document.getElementById("spAiChatInput");
    const sendButton = document.getElementById("spAiSendButton");
    const agentGuide = document.getElementById("spAiAgentGuide");
    const agentConnectButton = document.getElementById("spAiAgentConnectButton");
    const agentCancelButton = document.getElementById("spAiAgentCancel");
    const agentTaskStatusTemplate = root.dataset.agentTaskUrl || "";
    const agentHeaderStatus = root.querySelector(".sp-ai-status span");
    let activeAgentTaskId = "";
    let activeAgentTaskAgentId = "";
    let activeAgentTaskProjectId = "";
    let activeAgentRequestController = null;
    let agentTaskPollTimer = null;
    let activeExecutionArticle = null;
    let activeExecutionStatus = null;
    let activeExecutionOperations = null;

    function ensureAgentExecutionArticle() {
        if (activeExecutionArticle?.isConnected) return;
        const article = document.createElement("article");
        article.className = "sp-ai-message sp-ai-message-assistant sp-ai-agent-execution";
        const avatar = document.createElement("span");
        avatar.className = "sp-ai-message-avatar";
        avatar.textContent = "K";
        const bubble = document.createElement("div");
        bubble.className = "sp-ai-message-bubble";
        const title = document.createElement("strong");
        title.textContent = t("agentExecutionTitle");
        const status = document.createElement("p");
        status.className = "sp-ai-agent-execution-state";
        status.setAttribute("role", "status");
        const operations = document.createElement("ul");
        operations.className = "sp-ai-agent-execution-steps";
        bubble.append(title, status, operations);
        article.append(avatar, bubble);
        messagesNode?.appendChild(article);
        activeExecutionArticle = article;
        activeExecutionStatus = status;
        activeExecutionOperations = operations;
    }

    function renderAgentExecution(stage, operations = []) {
        ensureAgentExecutionArticle();
        const stageKeys = {
            thinking: "agentThinking", selecting_tools: "agentSelectingTools", executing_tool: "agentExecutingTool",
            waiting_approval: "agentWaitingApproval", validating_result: "agentValidatingResult", cancelling: "agentCancelRequested",
            completed: "agentTaskCompleted", failed: "agentTaskFailed", cancelled: "agentCancelled", rejected: "agentApprovalRejected"
        };
        activeExecutionStatus.textContent = t(stageKeys[stage] || "agentThinking");
        activeExecutionOperations.replaceChildren();
        const operationKeys = { completed: "agentOperationCompleted", failed: "agentOperationFailed" };
        (Array.isArray(operations) ? operations.slice(-12) : []).forEach((operation) => {
            if (!operation || typeof operation.tool !== "string") return;
            const item = document.createElement("li");
            const tool = document.createElement("code");
            tool.textContent = operation.tool.slice(0, 100);
            const state = document.createElement("span");
            state.textContent = t(operationKeys[operation.status] || "agentExecutingTool");
            item.append(tool, state);
            activeExecutionOperations.appendChild(item);
        });
        if (messagesNode) messagesNode.scrollTop = messagesNode.scrollHeight;
    }

    function agentTaskUrl(taskId) {
        return agentTaskStatusTemplate.replace("TASK_ID", encodeURIComponent(taskId));
    }

    function createAgentTaskId() {
        if (window.crypto?.randomUUID) return window.crypto.randomUUID();
        const bytes = new Uint8Array(16);
        if (window.crypto?.getRandomValues) window.crypto.getRandomValues(bytes);
        else bytes.forEach((_, index) => { bytes[index] = Math.floor(Math.random() * 256); });
        bytes[6] = (bytes[6] & 0x0f) | 0x40;
        bytes[8] = (bytes[8] & 0x3f) | 0x80;
        const hex = Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("");
        return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
    }

    function updateAgentHeaderStatus(key, fallback) {
        if (agentHeaderStatus) agentHeaderStatus.textContent = t(key) || fallback;
    }

    function stopAgentTaskPolling() {
        if (agentTaskPollTimer) window.clearInterval(agentTaskPollTimer);
        agentTaskPollTimer = null;
    }

    function clearActiveAgentTask(finalKey, fallback) {
        stopAgentTaskPolling();
        activeAgentTaskId = "";
        activeAgentTaskAgentId = "";
        activeAgentTaskProjectId = "";
        activeAgentRequestController = null;
        if (agentCancelButton) {
            agentCancelButton.hidden = true;
            agentCancelButton.disabled = false;
        }
        if (finalKey) updateAgentHeaderStatus(finalKey, fallback);
    }

    async function pollAgentTaskStatus() {
        if (!activeAgentTaskId || !agentTaskStatusTemplate || document.visibilityState === "hidden") return;
        try {
            const response = await fetch(agentTaskUrl(activeAgentTaskId), { credentials: "same-origin", headers: { "Accept": "application/json" } });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) return;
            const stageKeys = {
                thinking: "agentThinking", selecting_tools: "agentSelectingTools", executing_tool: "agentExecutingTool",
                waiting_approval: "agentWaitingApproval", validating_result: "agentValidatingResult", cancelling: "agentCancelRequested",
                completed: "agentTaskCompleted", failed: "agentTaskFailed", cancelled: "agentCancelled", rejected: "agentApprovalRejected"
            };
            const stage = payload.stage || payload.status || "thinking";
            updateAgentHeaderStatus(stageKeys[stage] || "agentThinking", stage);
            renderAgentExecution(stage, payload.operations);
            if (["completed", "failed", "cancelled", "rejected"].includes(payload.status)) {
                clearActiveAgentTask(stageKeys[payload.status] || "agentTaskCompleted", payload.status);
            }
        } catch (_) {
            // Status polling is advisory; the chat response remains authoritative.
        }
    }

    function activateAgentTask(taskId, agentId, projectId) {
        if (!taskId || !agentId || !projectId) return;
        activeAgentTaskId = taskId;
        activeAgentTaskAgentId = agentId;
        activeAgentTaskProjectId = String(projectId);
        if (agentCancelButton && agentTaskStatusTemplate) {
            agentCancelButton.hidden = false;
            agentCancelButton.disabled = false;
        }
        updateAgentHeaderStatus("agentThinking", "Thinking");
        renderAgentExecution("thinking", []);
        if (agentTaskStatusTemplate) {
            stopAgentTaskPolling();
            pollAgentTaskStatus();
            agentTaskPollTimer = window.setInterval(pollAgentTaskStatus, 900);
        }
    }

    agentCancelButton?.addEventListener("click", async () => {
        if (!activeAgentTaskId || !agentTaskStatusTemplate || agentCancelButton.disabled) return;
        agentCancelButton.disabled = true;
        updateAgentHeaderStatus("agentCancelRequested", "Cancellation requested");
        try {
            const response = await fetch(`${agentTaskUrl(activeAgentTaskId)}/cancel`, {
                method: "POST", credentials: "same-origin",
                headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken, "Accept": "application/json" },
                body: JSON.stringify({ agent_id: activeAgentTaskAgentId, project_id: activeAgentTaskProjectId })
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || t("agentTaskFailed"));
            updateAgentHeaderStatus(payload.current_tool_may_finish ? "agentCancelRequested" : "agentCancelled", payload.status);
            document.querySelectorAll(".sp-ai-agent-approval button").forEach((button) => { button.disabled = true; });
            const approvalStatus = document.querySelectorAll(".sp-ai-agent-approval-status");
            approvalStatus.forEach((node) => { node.textContent = t("agentCancelled"); });
            activeAgentRequestController?.abort();
            pollAgentTaskStatus();
        } catch (error) {
            agentCancelButton.disabled = false;
            updateAgentHeaderStatus("agentTaskFailed", error instanceof Error ? error.message : "Cancel failed");
        }
    });

    window.addEventListener("pagehide", stopAgentTaskPolling, { once: true });

    internalAgentSelect?.addEventListener("change", () => {
        const modelId = internalAgentSelect.selectedOptions?.[0]?.dataset.model;
        if (modelId && modelSelect && Array.from(modelSelect.options).some((item) => item.value === modelId)) {
            modelSelect.value = modelId;
            modelSelect.dispatchEvent(new Event("change", { bubbles: true }));
        }
    });

    // Open the existing global Agent dialog in-place. The modal's Continue action
    // handles the authenticated connection flow after the visitor chooses a client.
    agentConnectButton?.addEventListener("click", () => {
        const launcher = document.querySelector("#knAgentMenuRoot .kn-agent-launcher");
        if (launcher && launcher.getAttribute("aria-expanded") !== "true") {
            launcher.click();
        } else if (!launcher) {
            addMessage("assistant", langCode === "hy"
                ? "Agent-ի կարգավորումները հասանելի չեն․ թարմացրու էջը և կրկին փորձիր։"
                : langCode === "ru"
                    ? "Настройки Agent недоступны. Обновите страницу и попробуйте снова."
                    : "Agent settings are unavailable. Refresh the page and try again.", "sp-ai-message-error");
        }
    });

    let initialGuideDismissed = false;
    function dismissInitialGuide() {
        if (initialGuideDismissed || !agentGuide) return;
        initialGuideDismissed = true;
        agentGuide.hidden = true;
        agentGuide.setAttribute("aria-hidden", "true");
    }
    const previewFrame = document.getElementById("spAiPreviewFrame");
    const previewUrl = document.getElementById("spPreviewUrl");
    const blueprintSummary = document.getElementById("spAiBlueprintSummary");
    const blueprintSections = document.getElementById("spAiBlueprintSections");
    const blueprintState = document.getElementById("spAiBlueprintState");
    const uploadInput = document.getElementById("spAiImageUpload");
    const uploadList = document.getElementById("spAiUploadList");
    const imageStatus = document.getElementById("spAiImageStatus");
    const generateImageButton = document.getElementById("spAiGenerateImage");
    const vortexButton = document.getElementById("spAiVortexSubmit");
    const vortexStatus = document.getElementById("spAiVortexStatus");
    const blueprintPayload = document.getElementById("spAiBlueprintPayload");
    const websiteHtmlPayload = document.getElementById("spAiWebsiteHtmlPayload");
    const websiteCssPayload = document.getElementById("spAiWebsiteCssPayload");
    const websiteJsPayload = document.getElementById("spAiWebsiteJsPayload");

    const controls = {
        style: document.getElementById("spAiStyleSelect"),
        layout: document.getElementById("spAiLayoutSelect"),
        font: document.getElementById("spAiFontSelect"),
        motion: document.getElementById("spAiMotionSelect"),
        primary: document.getElementById("spAiPrimaryColor"),
        secondary: document.getElementById("spAiSecondaryColor"),
    };


    // Accessible, route-local select menus. The native selects remain the single
    // source of truth so the AI request, live preview and existing change handlers
    // continue to use the original model IDs and design values.
    const customSelectControllers = new Map();
    let activeCustomSelect = null;

    const selectTones = {
        modern: "#6bbcff", minimal: "#c7d9e7", corporate: "#84b8e8", luxury: "#dfb77e",
        creative: "#c59aff", futuristic: "#67dfd0", reference: "#9dbbd2",
        balanced: "#6bbcff", editorial: "#c59aff", grid: "#67dfd0", immersive: "#e5a0b3",
        geometric: "#82c8ee", technical: "#75d9d0", subtle: "#87b8dc", expressive: "#d39cff", none: "#a8b6c4"
    };

    function enhanceSelect(select) {
        if (!select || customSelectControllers.has(select)) return null;
        const field = select.parentElement;
        if (!field) return null;
        const label = field.querySelector(`label[for="${CSS.escape(select.id)}"]`)
            || field.querySelector("label");
        const labelId = label?.id || `${select.id}Label`;
        if (label && !label.id) label.id = labelId;

        const control = document.createElement("div");
        control.className = "sp-ai-select-control";
        const trigger = document.createElement("button");
        trigger.type = "button";
        trigger.id = `${select.id}-custom-trigger`;
        trigger.className = "sp-ai-select-trigger";
        trigger.setAttribute("aria-haspopup", "listbox");
        trigger.setAttribute("aria-expanded", "false");
        trigger.setAttribute("aria-labelledby", labelId);
        trigger.setAttribute("aria-controls", `${select.id}-options`);

        const value = document.createElement("span");
        value.className = "sp-ai-select-value";
        value.id = `${select.id}-custom-value`;
        trigger.setAttribute("aria-labelledby", `${labelId} ${value.id}`);
        const mark = document.createElement("i");
        mark.className = "sp-ai-select-mark";
        mark.setAttribute("aria-hidden", "true");
        const arrow = document.createElement("span");
        arrow.className = "sp-ai-select-arrow";
        arrow.setAttribute("aria-hidden", "true");
        arrow.textContent = "⌄";
        trigger.append(mark, value, arrow);

        const popover = document.createElement("div");
        popover.className = "sp-ai-select-popover";
        popover.id = `${select.id}-options`;
        popover.setAttribute("role", "listbox");
        popover.setAttribute("aria-label", label?.textContent?.trim() || "Choose an option");
        popover.hidden = true;
        document.body.appendChild(popover);

        const state = { select, field, label, control, trigger, value, mark, popover, options: [], activeIndex: 0, open: false, cleanup: null };

        function selectedIndex() {
            return Math.max(0, Array.from(select.options).findIndex((option) => option.value === select.value));
        }

        function renderValue() {
            const option = select.selectedOptions?.[0] || select.options[0];
            const text = option?.textContent?.trim() || "Choose an option";
            value.textContent = text;
            const tone = selectTones[option?.value] || "#83bce8";
            mark.style.setProperty("--sp-select-tone", tone);
            trigger.setAttribute("aria-label", `${label?.textContent?.trim() || "Option"}: ${text}`);
            trigger.disabled = select.disabled;
            trigger.classList.toggle("is-disabled", select.disabled);
        }

        function positionPopover() {
            if (!state.open) return;
            const rect = trigger.getBoundingClientRect();
            const width = Math.min(Math.max(rect.width, 190), window.innerWidth - 24);
            const optionHeight = 42;
            const naturalHeight = Math.min(state.options.length * optionHeight + 12, 276);
            const roomBelow = window.innerHeight - rect.bottom - 14;
            const roomAbove = rect.top - 14;
            const placeAbove = roomBelow < Math.min(naturalHeight, 170) && roomAbove > roomBelow;
            const maxHeight = Math.max(120, Math.min(276, placeAbove ? roomAbove : roomBelow));
            const height = Math.min(naturalHeight, maxHeight);
            const left = Math.max(12, Math.min(rect.left, window.innerWidth - width - 12));
            const top = placeAbove ? Math.max(12, rect.top - height - 8) : Math.min(window.innerHeight - height - 12, rect.bottom + 8);
            popover.style.left = `${left}px`;
            popover.style.top = `${top}px`;
            popover.style.width = `${width}px`;
            popover.style.maxHeight = `${maxHeight}px`;
        }

        function setActive(index) {
            if (!state.options.length) return;
            state.activeIndex = (index + state.options.length) % state.options.length;
            state.options.forEach((optionNode, i) => {
                const active = i === state.activeIndex;
                optionNode.classList.toggle("is-active", active);
                optionNode.setAttribute("aria-selected", String(i === selectedIndex()));
            });
            trigger.setAttribute("aria-activedescendant", state.options[state.activeIndex].id);
            const activeNode = state.options[state.activeIndex];
            const top = activeNode.offsetTop;
            if (top < popover.scrollTop) popover.scrollTop = top;
            else if (top + activeNode.offsetHeight > popover.scrollTop + popover.clientHeight) {
                popover.scrollTop = top + activeNode.offsetHeight - popover.clientHeight;
            }
        }

        function close() {
            if (!state.open) return;
            state.open = false;
            trigger.setAttribute("aria-expanded", "false");
            trigger.removeAttribute("aria-activedescendant");
            popover.hidden = true;
            popover.replaceChildren();
            state.options = [];
            if (state.cleanup) state.cleanup();
            state.cleanup = null;
            if (activeCustomSelect === state) activeCustomSelect = null;
        }

        function choose(index) {
            const option = select.options[index];
            if (!option || option.disabled) return;
            select.value = option.value;
            renderValue();
            select.dispatchEvent(new Event("input", { bubbles: true }));
            select.dispatchEvent(new Event("change", { bubbles: true }));
            close();
            trigger.focus({ preventScroll: true });
        }

        function open() {
            if (select.disabled) return;
            if (activeCustomSelect && activeCustomSelect !== state) activeCustomSelect.close();
            if (state.open) { close(); return; }
            state.open = true;
            activeCustomSelect = state;
            state.options = [];
            popover.replaceChildren();
            Array.from(select.options).forEach((option, index) => {
                const item = document.createElement("div");
                item.className = "sp-ai-select-option";
                item.id = `${popover.id}-option-${index}`;
                item.setAttribute("role", "option");
                item.setAttribute("aria-selected", String(index === selectedIndex()));
                item.setAttribute("aria-disabled", String(option.disabled));
                item.classList.toggle("is-disabled", option.disabled);
                item.dataset.index = String(index);
                const dot = document.createElement("i");
                dot.className = "sp-ai-option-dot";
                dot.style.setProperty("--sp-select-tone", selectTones[option.value] || "#83bce8");
                dot.setAttribute("aria-hidden", "true");
                const textNode = document.createElement("span");
                textNode.className = "sp-ai-option-label";
                textNode.textContent = option.textContent.trim();
                const check = document.createElement("span");
                check.className = "sp-ai-option-check";
                check.setAttribute("aria-hidden", "true");
                check.textContent = "✓";
                item.append(dot, textNode, check);
                item.addEventListener("pointermove", () => setActive(index), { passive: true });
                item.addEventListener("pointerdown", (event) => event.preventDefault());
                item.addEventListener("click", () => choose(index));
                popover.appendChild(item);
                state.options.push(item);
            });
            popover.hidden = false;
            trigger.setAttribute("aria-expanded", "true");
            setActive(selectedIndex());
            positionPopover();

            const onOutside = (event) => {
                if (!popover.contains(event.target) && !trigger.contains(event.target)) close();
            };
            const onReposition = () => positionPopover();
            document.addEventListener("pointerdown", onOutside, true);
            window.addEventListener("resize", onReposition, { passive: true });
            window.addEventListener("scroll", onReposition, { passive: true, capture: true });
            state.cleanup = () => {
                document.removeEventListener("pointerdown", onOutside, true);
                window.removeEventListener("resize", onReposition);
                window.removeEventListener("scroll", onReposition, true);
            };
        }

        trigger.addEventListener("click", open);
        trigger.addEventListener("keydown", (event) => {
            if (event.key === "ArrowDown" || event.key === "ArrowUp") {
                event.preventDefault();
                if (!state.open) open();
                else setActive(state.activeIndex + (event.key === "ArrowDown" ? 1 : -1));
            } else if (event.key === "Home" && state.open) {
                event.preventDefault(); setActive(0);
            } else if (event.key === "End" && state.open) {
                event.preventDefault(); setActive(state.options.length - 1);
            } else if ((event.key === "Enter" || event.key === " ") && state.open) {
                event.preventDefault(); choose(state.activeIndex);
            } else if (event.key === "Escape" && state.open) {
                event.preventDefault(); close();
            } else if (event.key === "Tab" && state.open) {
                close();
            }
        });

        select.classList.add("sp-ai-native-select");
        select.tabIndex = -1;
        select.setAttribute("aria-hidden", "true");
        select.insertAdjacentElement("afterend", control);
        control.appendChild(trigger);
        select.addEventListener("change", renderValue);
        renderValue();
        state.close = close;
        state.refresh = renderValue;
        customSelectControllers.set(select, state);
        return state;
    }

    function refreshCustomSelect(select) {
        customSelectControllers.get(select)?.refresh();
    }

    [modelSelect, actionModeSelect, controls.style, controls.layout, controls.font, controls.motion].forEach(enhanceSelect);

    const copy = {
        en: {
            actionPermissionLabel: "MODEL ACTION PERMISSIONS", actionPermissionNote: "Choose what the selected model may do in this website project.", actionAuto: "Automatic — chat or website task", actionChat: "Chat only — no website changes", actionCreate: "Create a new website", actionEdit: "Modify the current website", actionCss: "Edit existing CSS only", actionNeedsSite: "Create a website preview first. Editing permissions are available after the first website is generated.",
            vortexKicker: "PROJECT DELIVERY", vortexTitle: "Send your finished website to KNOWME Studio", vortexHelp: "The generated HTML, CSS, optional JavaScript and project brief will be packed into an editable website ZIP for KNOWME Studio.", contactName: "Your name *", contactEmail: "Email address *", contactPhone: "Phone / Telegram (optional)", contactCompany: "Company / brand (optional)", contactDomain: "Preferred domain (optional)", contactConsent: "I agree that KNOWME Studio may review this project and contact me about it.", vortexSubmit: "Send", vortexSending: "Preparing and sending…", vortexNeedDesign: "First describe your website in the AI chat and wait for the design preview to update.", vortexSuccess: "Project #{id} was sent to KNOWME Studio. The editable starter ZIP is ready in the Admin Dashboard.", vortexPackageWarning: "The project was received, but the ZIP could not be created. Check the server log.", vortexFailure: "The project could not be sent. Check the required fields and try again.",
            agentAccessTitle: "External AI Agent access", agentClaimSent: "To connect an external AI assistant, check your email and confirm this project. After confirmation, you can manage connected AI clients in KNOWME Integrations.", agentClaimFailed: "Your project was received, but the external AI verification email could not be sent. Contact KNOWME Studio and quote your project number.", agentManage: "Open KNOWME Integrations",
            builderTitle: "Build your website with AI",
            builderIntro: "Ask questions or describe a website. KNOWME AI builds or edits the site only when you ask.",
            ready: "READY", thinking: "KNOWME AI is thinking…", failed: "The request could not be completed. Please try again.", chatTyping: "KNOWME AI is replying…", chatFailed: "I could not get a reply just now. Please try again or choose another model.",
            progressHeader: "WEBSITE BUILD PROCESS", progressIntro: "KNOWME AI is preparing your website. Follow the steps below to see what the Builder is doing.", progressWorking: "IN PROGRESS", progressDone: "COMPLETED", progressFailed: "NEEDS ATTENTION", progressModel: "Selected model",
            progressChatHeader: "MESSAGE RESPONSE", progressChatIntro: "KNOWME AI is working on your message. Here are the steps involved in preparing the reply.", progressChatReadTitle: "Reading your message", progressChatReadDetail: "Checking the latest message and the conversation context.", progressChatUnderstandTitle: "Understanding your request", progressChatUnderstandDetail: "Identifying the question, language and kind of help you need.", progressChatRequestTitle: "Contacting the selected model", progressChatRequestDetail: "Sending the conversation to the AI model you selected.", progressChatReplyTitle: "Preparing the reply", progressChatReplyDetail: "Receiving the model response and preparing it for display in the chat.", progressChatDisclosure: "These are visible request-processing steps, not a transcript of the model's private internal reasoning.", progressChatCompleted: "Your message has been answered.",
            progressStepBriefTitle: "Reading your brief", progressStepBriefDetail: "Collecting your latest request, website goals and existing design context.",
            progressStepRequestTitle: "Sending the request", progressStepRequestDetail: "Preparing the prompt and routing it to the AI model you selected.",
            progressStepBuildTitle: "Building the website", progressStepBuildDetail: "The model is interpreting the brief, planning the page structure and generating HTML/CSS. JavaScript is added only when the requested features need it.",
            progressStepCheckTitle: "Checking the generated files", progressStepCheckDetail: "Confirming that HTML, CSS and optional JavaScript pass the server safety checks and Builder size limits.",
            progressStepPreviewTitle: "Updating the live preview", progressStepPreviewDetail: "Loading the same generated files into the isolated website preview.",
            progressDisclosure: "These are the Builder's workflow stages, not a transcript of the model's private internal reasoning.", progressCompleted: "The website files have been received, checked and applied to the live preview.", progressErrorPrefix: "This step could not be completed:", progressInvalidFiles: "The model response did not contain complete HTML and CSS files. Try again or choose another model.",
            imageWorking: "Generating a concept image…", imageReady: "Concept image generated and added to your project attachments.", imageAttachFailed: "The image is previewed, but could not be attached. Upload it separately or remove another reference image.",
            imageFailed: "Image generation is unavailable right now.", previewKicker: "LIVE WEBSITE", previewTitle: "Your website takes shape", live: "LIVE PREVIEW",
            previewNote: "Live preview of the generated website · not published yet", blueprintPending: "Waiting for your first design", blueprintReady: "Blueprint updated",
            structureEmpty: "Your page structure and content plan will appear here after the first AI design response.", applied: "Blueprint applied to the project brief.",
            uploadError: "Use up to 4 PNG, JPG or WEBP images, 2 MB each (8 MB total).", uploading: "Checking image references…", removed: "Remove image",
            addAgentButton: "+ Add Agent", internalAgentSelect: "INTERNAL KNOWME AGENT", defaultInternalAgent: "KNOWME AI · no agent tools", connectAgentSite: "Connect agent to website", agentModelChoiceNote: "Connect ChatGPT, Claude or Grok Build to work on this website project", agentDefaultBadge: "START HERE", agentConnected: "MCP CLIENT CONNECTED", agentAuthorized: "MCP AUTHORIZED · AWAITING FIRST REQUEST", agentConnectedShort: "Connected", agentAuthorizedShort: "Authorized", agentProjectVerified: "PROJECT ACCESS VERIFIED", agentConnectedProject: "Authorized for project", agentNoActiveClient: "Project verified · no active AI client yet", manageAgents: "Manage agents ↗", agentApprovalTitle: "Approval required for project changes", agentApprovalLead: "The agent proposes the following write action(s) for project #{project}. Review the exact tool arguments before continuing.", agentApprovalDetails: "Review exact action data", agentApprove: "Approve and continue", agentReject: "Reject", agentApprovalRunning: "Executing the approved action…", agentApprovalRejecting: "Rejecting action…", agentApprovalNext: "The agent requested another approval.", agentApprovalRejected: "Rejected. No proposed write was performed.", agentApprovalCompleted: "Approved action completed.", agentCompletedActions: "Completed tool actions",
            agentGuideTitle: "How to get the exact website you want", agentGuideIntro: "Give KNOWME AI one complete brief: what to build, for whom, which sections it needs, how every interaction should work and what to avoid. Do not ask only for extra buttons—describe the whole working website.", agentGuideStructure: "Goal and audience: explain the business, target visitors, pages, page sections and the content each page needs.", agentGuideDesign: "Visual direction: provide reference links or images, colors, typography, layout, responsive behavior and accessibility needs.", agentGuideInteractions: "Behavior: specify exactly what each button, link, form, filter and menu must do. Require working navigation, validation and responsive states—not decorative buttons or dead controls. State what must remain unchanged.", agentGuideThreeD: "Three.js and 3D: describe the object, scene, scale, position, camera, lighting and animation. Ask for a real interactive Three.js scene, not just a static image. Select approved models from the KNOWME 3D library or Sketchfab below; the authorized agent can use selected assets in this project.", agentGuideExample: "Example: “Build a complete responsive site for my brand with Home, Services and Contact pages. Make every call-to-action functional. Add an interactive Three.js product scene and use the 3D model I selected below.”",
            free3dAssets: "3D MODEL LIBRARY", free3dAssetsHelp: "Select up to 12 license-verified models for your website brief", knowmeSketchfabNote: "KNOWME assets are available immediately. Sketchfab assets require the project owner to connect their Sketchfab account and confirm the model license before import.", noKnowmeAssetsNote: "No additional KNOWME 3D assets are available yet. You can still search Sketchfab below.", modelSourceAttribution: "Model source and attribution ↗", sketchfabTitle: "Explore Sketchfab 3D models", sketchfabIntro: "Search downloadable CC0 / CC Attribution models or paste a Sketchfab model link.", sketchfabOpen: "Open Sketchfab ↗", sketchfabSearchLabel: "Model name or Sketchfab URL", sketchfabSearchPlaceholder: "e.g. planet, architecture, chair…", sketchfabSearchButton: "Search models", sketchfabPolicy: "Only downloadable models under approved commercial-use licenses appear here. Import requires Sketchfab sign-in after your project email is verified.", sketchfabAttributionNote: "Sketchfab models are not copied from the public viewer. Each project owner signs in to Sketchfab, imports eligible downloadable files, and the original creator/license attribution is kept with the published website.",
                        send: "Send", modelLabel: "AI DESIGN ENGINE", modelNote: "Available models · availability and limits may vary", chatTitle: "KNOWME AI", chatSubtitle: "Your design partner",
            welcome: "Hello! I can answer your questions, discuss your idea, or build and refine a website when you ask. What would you like help with?",
            suggestBusiness: "Business website", suggestPortfolio: "Creative portfolio", suggestFuturistic: "Futuristic landing page", inputLabel: "Ask a question or describe a website", inputPlaceholder: "Ask KNOWME AI anything, or describe a website to build…",
            composerHint: "Chat normally, ask a question, or describe a website to create or edit.", privacyNote: "Prompts are sent through OpenRouter to the selected model provider. Do not enter passwords or confidential information.",
            blueprintKicker: "PROJECT BLUEPRINT", blueprintTitle: "Structure, design and assets", structureLabel: "SITE STRUCTURE", structureHelp: "AI-suggested sections",
            designControls: "DESIGN CONTROLS", designControlsHelp: "Adjust the concept", styleLabel: "Style", layoutLabel: "Layout", fontLabel: "Typography", motionLabel: "Motion", primaryColor: "Primary", secondaryColor: "Accent",
            applyBlueprint: "Apply to project brief", assetsLabel: "IMAGES & VISUALS", assetsHelp: "Upload references or generate a concept", uploadTitle: "Upload reference images", uploadHint: "PNG, JPG or WEBP · up to 4 images · 2 MB each",
            uploadPrivacy: "Images are attached to your project brief and shown in the preview. The selected text model does not inspect image pixels.", generateImage: "Generate concept image", blueprintFooter: "Your design is a live concept. The final scope is confirmed with KNOWME Studio.",
            continueBrief: "Continue to project details →", detailsKicker: "PROJECT REQUEST", detailsTitle: "Review your project details", detailsIntro: "The AI blueprint can pre-fill the brief. Review the choices, complete your contact details and submit your request.",
            generating: "Generating…", appliedLabel: "Applied", uploadCount: "reference image(s) selected", generatingDone: "Download the generated visual from the browser preview if needed."
        },
        hy: {
            actionPermissionLabel: "ՄՈԴԵԼԻ ԳՈՐԾՈՂՈՒԹՅՈՒՆՆԵՐԻ ԹՈՒՅԼՏՎՈՒԹՅՈՒՆՆԵՐ", actionPermissionNote: "Ընտրիր, թե ընտրված մոդելը ինչ կարող է անել այս կայքի նախագծում։", actionAuto: "Ավտոմատ՝ զրույց կամ կայքի աշխատանք", actionChat: "Միայն զրույց՝ առանց կայքի փոփոխության", actionCreate: "Ստեղծել նոր կայք", actionEdit: "Փոփոխել ընթացիկ կայքը", actionCss: "Խմբագրել միայն առկա CSS-ը", actionNeedsSite: "Նախ ստեղծիր կայքի նախադիտումը։ Խմբագրման թույլտվությունները հասանելի կլինեն առաջին կայքի գեներացումից հետո։",
            vortexKicker: "ՆԱԽԱԳԾԻ ՈՒՂԱՐԿՈՒՄ", vortexTitle: "Ուղարկիր պատրաստած կայքդ KNOWME Studio-ին", vortexHelp: "Գեներացված HTML-ը, CSS-ը, անհրաժեշտության դեպքում JavaScript-ը և նախագծի տվյալները կներառվեն խմբագրվող ZIP փաթեթում՝ KNOWME Studio-ի համար։", contactName: "Անուն, ազգանուն *", contactEmail: "Էլեկտրոնային հասցե *", contactPhone: "Հեռախոս / Telegram (ըստ ցանկության)", contactCompany: "Ընկերություն / բրենդ (ըստ ցանկության)", contactDomain: "Նախընտրելի դոմեն (ըստ ցանկության)", contactConsent: "Համաձայն եմ, որ KNOWME Studio-ն ուսումնասիրի նախագիծը և կապ հաստատի ինձ հետ։", vortexSubmit: "Ուղարկել", vortexSending: "Փաթեթը պատրաստվում և ուղարկվում է…", vortexNeedDesign: "Նախ նկարագրիր կայքիդ գաղափարը AI չաթում և սպասիր, մինչև նախադիտումը թարմացվի։", vortexSuccess: "Նախագիծ #{id}-ը ուղարկվեց KNOWME Studio-ին։ Խմբագրվող ZIP-ը պատրաստ է Admin Dashboard-ում։", vortexPackageWarning: "Նախագիծն ընդունվել է, բայց ZIP-ը չհաջողվեց ստեղծել։ Ստուգիր սերվերի log-ը։", vortexFailure: "Նախագիծը չհաջողվեց ուղարկել։ Ստուգիր պարտադիր դաշտերը և կրկին փորձիր։",
            agentAccessTitle: "Արտաքին AI Agent-ի հասանելիություն", agentClaimSent: "Արտաքին AI օգնականին միացնելու համար ստուգիր էլ․ փոստդ և հաստատիր այս նախագիծը։ Հաստատումից հետո կարող ես կառավարել միացված AI հաճախորդներին KNOWME Integrations բաժնից։", agentClaimFailed: "Նախագիծն ընդունվել է, սակայն արտաքին AI-ին միանալու հաստատման նամակը չհաջողվեց ուղարկել։ Կապ հաստատիր KNOWME Studio-ի հետ և նշիր նախագծի համարը։", agentManage: "Բացել KNOWME Integrations-ը",
            builderTitle: "Ստեղծիր քո կայքը AI-ի օգնությամբ",
            builderIntro: "Հարցեր տուր կամ նկարագրիր կայքիդ գաղափարը․ KNOWME AI-ն կայք կկառուցի կամ կփոփոխի, երբ դա խնդրես։",
            ready: "ՊԱՏՐԱՍՏ Է", thinking: "KNOWME AI-ն մտածում է…", failed: "Հարցումը չհաջողվեց։ Կրկին փորձիր։", chatTyping: "KNOWME AI-ն պատասխանում է…", chatFailed: "Այս պահին չհաջողվեց ստանալ պատասխանը։ Փորձիր կրկին կամ ընտրիր այլ մոդել։",
            progressHeader: "ԿԱՅՔԻ ԿԱՌՈՒՑՄԱՆ ԸՆԹԱՑՔԸ", progressIntro: "KNOWME AI-ն պատրաստում է քո կայքը։ Ստորև կարող ես հետևել Builder-ի աշխատանքային փուլերին։", progressWorking: "ԸՆԹԱՑՔԻ ՄԵՋ Է", progressDone: "ԱՎԱՐՏՎԱԾ Է", progressFailed: "ՊԱՀԱՆՋՈՒՄ Է ՈՒՇԱԴՐՈՒԹՅՈՒՆ", progressModel: "Ընտրված մոդել",
            progressChatHeader: "ՀԱՐՑՄԱՆ ՄՇԱԿՄԱՆ ԸՆԹԱՑՔԸ", progressChatIntro: "KNOWME AI-ն մշակում է քո հաղորդագրությունը։ Այստեղ կարող ես հետևել պատասխանի պատրաստման քայլերին։", progressChatReadTitle: "Կարդում է հաղորդագրությունը", progressChatReadDetail: "Ուսումնասիրում է վերջին հաղորդագրությունն ու զրույցի համատեքստը։", progressChatUnderstandTitle: "Հասկանում է հարցումը", progressChatUnderstandDetail: "Որոշում է հարցի իմաստը, լեզուն և անհրաժեշտ օգնության տեսակը։", progressChatRequestTitle: "Կապվում է ընտրված մոդելի հետ", progressChatRequestDetail: "Զրույցն ուղարկում է քո ընտրած AI մոդելին։", progressChatReplyTitle: "Պատրաստում է պատասխանը", progressChatReplyDetail: "Ստանում է մոդելի պատասխանը և պատրաստում այն չաթում ցուցադրելու համար։", progressChatDisclosure: "Սրանք հարցման մշակման տեսանելի քայլերն են, ոչ թե մոդելի գաղտնի ներքին reasoning-ի գրառումը։", progressChatCompleted: "Քո հաղորդագրությանը պատասխան է տրվել։",
            progressStepBriefTitle: "Ուսումնասիրում է նկարագրությունը", progressStepBriefDetail: "Հավաքում է վերջին խնդրանքը, կայքի նպատակներն ու արդեն ստեղծված դիզայնի տվյալները։",
            progressStepRequestTitle: "Ուղարկում է հարցումը", progressStepRequestDetail: "Նախապատրաստում է հարցումը և փոխանցում քո ընտրած AI մոդելին։",
            progressStepBuildTitle: "Կառուցում է կայքը", progressStepBuildDetail: "Մոդելը մշակում է նկարագրությունը, պլանավորում էջերի կառուցվածքը և ստեղծում HTML/CSS կոդը։ JavaScript ավելացվում է միայն այն դեպքում, երբ պահանջվող ֆունկցիաներին այն անհրաժեշտ է։",
            progressStepCheckTitle: "Ստուգում է գեներացված ֆայլերը", progressStepCheckDetail: "Ստուգում է, որ HTML-ը, CSS-ը և անհրաժեշտության դեպքում JavaScript-ը անցնեն սերվերի անվտանգության ստուգումներն ու չափի սահմանաչափերը։",
            progressStepPreviewTitle: "Թարմացնում է կենդանի նախադիտումը", progressStepPreviewDetail: "Նույն գեներացված ֆայլերը բեռնում է մեկուսացված կայքի նախադիտման մեջ։",
            progressDisclosure: "Սրանք Builder-ի իրական աշխատանքային փուլերն են, ոչ թե մոդելի ներքին մտքերի կամ գաղտնի reasoning-ի գրառումը։", progressCompleted: "Կայքի ֆայլերը ստացվել, ստուգվել և տեղադրվել են կենդանի նախադիտման մեջ։", progressErrorPrefix: "Այս փուլը չհաջողվեց ավարտել․", progressInvalidFiles: "Մոդելի պատասխանում ամբողջական HTML և CSS ֆայլեր չկան։ Փորձիր կրկին կամ ընտրիր մեկ այլ մոդել։",
            imageWorking: "Գեներացվում է կոնցեպտային նկար…", imageReady: "Նկարը ստեղծվել և կցվել է նախագծի հայտին։", imageAttachFailed: "Նկարը երևում է նախադիտման մեջ, բայց չկցվեց հայտին։ Վերբեռնիր այն առանձին կամ հեռացրու մեկ այլ նկար։", imageFailed: "Նկարների գեներացումը հիմա հասանելի չէ։",
            previewKicker: "ԿԱՅՔԻ ԿԵՆԴԱՆԻ ՆԱԽԱԴԻՏՈՒՄ", previewTitle: "Քո կայքը ձևավորվում է", live: "ԿԵՆԴԱՆԻ ՆԱԽԱԴԻՏՈՒՄ",
            previewNote: "Գեներացված կայքի կենդանի նախադիտում · դեռ հրապարակված չէ", blueprintPending: "Սպասում ենք առաջին դիզայնին", blueprintReady: "Blueprint-ը թարմացվել է",
            structureEmpty: "Կայքի կառուցվածքն ու բաժինները կհայտնվեն AI-ի առաջին պատասխանից հետո։", applied: "Blueprint-ը փոխանցվել է նախագծի հայտին։",
            uploadError: "Ընտրիր առավելագույնը 4 PNG, JPG կամ WEBP պատկեր՝ յուրաքանչյուրը մինչև 2 ՄԲ (ընդհանուր՝ 8 ՄԲ)։", uploading: "Ստուգվում են պատկերները…", removed: "Հեռացնել պատկերը",
            addAgentButton: "+ Ավելացնել Agent", internalAgentSelect: "KNOWME ՆԵՐՔԻՆ ԳՈՐԾԱԿԱԼ", defaultInternalAgent: "KNOWME AI · առանց գործիքների", connectAgentSite: "Միացնել Agent-ը կայքին", agentModelChoiceNote: "Միացրու ChatGPT-ը, Claude-ը կամ Grok Build-ը՝ այս կայքի նախագծի վրա աշխատելու համար", agentDefaultBadge: "ՍԿՍԻՐ ԱՅՍՏԵՂ", threeDPromptTitle: "AI-ին հուշիր՝ ինչպես օգտագործել ընտրված 3D մոդելները", threeDPromptHint: "Մոդել ընտրելուց հետո չաթում նկարագրիր՝ որտեղ տեղադրել այն, ինչ չափով, ինչ տեսախցիկի անկյունով, լուսավորմամբ և շարժումով։ Ընտրած մոդելները փոխանցվում են նախագծի համատեքստին։ Արտաքին Agent-ը կարող է օգտագործել հաստատված նախագծային asset-ները թույլտվությունից հետո, իսկ Sketchfab-ի մոդելները նախ պետք է ներմուծի նախագծի սեփականատերը։", agentConnected: "MCP ԳՈՐԾԱԿԱԼԸ ՄԻԱՑՎԱԾ Է", agentAuthorized: "MCP ԹՈՒՅԼՏՎՈՒԹՅՈՒՆԸ ՏՐՎԱԾ Է · ՍՊԱՍՈՒՄ Է ԱՌԱՋԻՆ ՀԱՐՑՄԱՆ", agentConnectedShort: "Միացված է", agentAuthorizedShort: "Թույլատրված է", agentProjectVerified: "ՆԱԽԱԳԾԻ ՀԱՍԱՆԵԼԻՈՒԹՅՈՒՆԸ ՀԱՍՏԱՏՎԱԾ Է", agentConnectedProject: "Թույլտվություն նախագծի համար", agentNoActiveClient: "Նախագիծը հաստատված է · ակտիվ AI կապ դեռ չկա", manageAgents: "Կառավարել Agent-ները ↗", agentApprovalTitle: "Նախագծի փոփոխությունների հաստատում", agentApprovalLead: "Գործակալը առաջարկում է հետևյալ փոփոխությունը նախագծում #{project}։ Շարունակելուց առաջ ստուգեք գործիքի ճշգրիտ տվյալները։", agentApprovalDetails: "Ստուգել գործողության տվյալները", agentApprove: "Հաստատել և շարունակել", agentReject: "Մերժել", agentApprovalRunning: "Հաստատված գործողությունը կատարվում է…", agentApprovalRejecting: "Գործողությունը մերժվում է…", agentApprovalNext: "Գործակալը խնդրել է ևս մեկ հաստատում։", agentApprovalRejected: "Մերժված է։ Առաջարկված փոփոխությունը չի կատարվել։", agentApprovalCompleted: "Հաստատված գործողությունն ավարտվել է։", agentCompletedActions: "Ավարտված գործիքային գործողություններ",
            agentGuideTitle: "Ինչպես ստանալ հենց այն կայքը, որը ցանկանում ես", agentGuideIntro: "KNOWME AI-ին տուր ամբողջական առաջադրանք՝ ինչ կառուցել, ում համար, ինչ բաժիններով, ինչպես պետք է աշխատի յուրաքանչյուր գործողություն և ինչից պետք է խուսափել։ Մի խնդրիր պարզապես մի քանի կոճակ ավելացնել․ նկարագրիր ամբողջական աշխատող կայքը։", agentGuideStructure: "Նպատակ և լսարան․ ներկայացրու բիզնեսը, թիրախային այցելուներին, էջերը, յուրաքանչյուր էջի բաժիններն ու անհրաժեշտ բովանդակությունը։", agentGuideDesign: "Տեսողական ուղղություն․ տրամադրիր օրինակների հղումներ կամ նկարներ, գույներ, տառատեսակներ, դասավորություն, հարմարվող դիզայնի և հասանելիության պահանջներ։", agentGuideInteractions: "Գործողություններ․ հստակ նշիր՝ ինչ պետք է անի յուրաքանչյուր կոճակ, հղում, ձև, ֆիլտր և ընտրացանկ։ Պահանջիր աշխատող նավիգացիա, տվյալների ստուգում և հարմարվող վիճակներ, ոչ թե պարզապես դեկորատիվ կոճակներ։ Նշիր նաև՝ ինչը չպետք է փոխվի։", agentGuideThreeD: "Three.js և 3D․ նկարագրիր օբյեկտը, տեսարանը, չափերը, դիրքը, տեսախցիկը, լուսավորությունն ու անիմացիան։ Պահանջիր իրական ինտերակտիվ Three.js տեսարան, ոչ թե պարզապես ստատիկ նկար։ Ստորև ընտրիր հաստատված մոդելներ KNOWME-ի 3D գրադարանից կամ Sketchfab-ից․ լիազորված Agent-ը կարող է դրանք օգտագործել այս նախագծում։", agentGuideExample: "Օրինակ․ «Կառուցիր իմ բրենդի ամբողջական հարմարվող կայքը՝ Գլխավոր, Ծառայություններ և Կապ էջերով։ Ակտիվացրու բոլոր CTA կոճակները։ Ավելացրու ինտերակտիվ Three.js ապրանքային տեսարան և օգտագործիր ստորև իմ ընտրած 3D մոդելը»։",
            free3dAssets: "3D ՄՈԴԵԼՆԵՐԻ ԳՐԱԴԱՐԱՆ", free3dAssetsHelp: "Ընտրիր մինչև 12 լիցենզիայի ստուգում անցած մոդել կայքիդ համար", knowmeSketchfabNote: "KNOWME-ի մոդելներն անմիջապես հասանելի են։ Sketchfab-ի մոդելները ներմուծելու համար նախագծի սեփականատերը պետք է միացնի իր Sketchfab հաշիվը և հաստատի մոդելի լիցենզիան։", noKnowmeAssetsNote: "KNOWME-ի լրացուցիչ 3D մոդելներ դեռ հասանելի չեն։ Ստորև կարող ես որոնել Sketchfab-ում։", modelSourceAttribution: "Մոդելի աղբյուրն ու հեղինակային նշումը ↗", sketchfabTitle: "Ուսումնասիրել Sketchfab-ի 3D մոդելները", sketchfabIntro: "Փնտրիր ներբեռնվող CC0 / CC Attribution լիցենզիայով մոդելներ կամ տեղադրիր Sketchfab մոդելի հղումը։", sketchfabOpen: "Բացել Sketchfab ↗", sketchfabSearchLabel: "Մոդելի անունը կամ Sketchfab հղումը", sketchfabSearchPlaceholder: "օր.՝ մոլորակ, ճարտարապետություն, աթոռ…", sketchfabSearchButton: "Որոնել մոդելներ", sketchfabPolicy: "Այստեղ ցուցադրվում են միայն ներբեռնվող մոդելները՝ հաստատված կոմերցիոն օգտագործման լիցենզիայով։ Ներմուծման համար պետք է մուտք գործել Sketchfab՝ նախագծի էլ․ փոստը հաստատելուց հետո։", sketchfabAttributionNote: "Sketchfab-ի մոդելները չեն պատճենվում հանրային դիտիչից։ Նախագծի սեփականատերը մուտք է գործում Sketchfab, ներմուծում համապատասխան ներբեռնվող ֆայլերը, իսկ սկզբնական ստեղծողի և լիցենզիայի նշումը պահպանվում է հրապարակված կայքում։",
                        send: "Ուղարկել", modelLabel: "AI ԴԻԶԱՅՆԻ ՇԱՐԺԻՉ", modelNote: "Հասանելի մոդելներ · հասանելիությունն ու սահմանաչափերը կարող են փոխվել", chatTitle: "KNOWME AI", chatSubtitle: "Քո դիզայնի գործընկերը",
            welcome: "Բարև։ Կարող եմ պատասխանել հարցերիդ, քննարկել գաղափարդ կամ քո խնդրանքով ստեղծել ու փոփոխել կայք։ Ինչո՞վ օգնեմ։",
            suggestBusiness: "Բիզնեսի կայք", suggestPortfolio: "Ստեղծագործական պորտֆոլիո", suggestFuturistic: "Ֆուտուրիստական landing page", inputLabel: "Հարց տուր կամ նկարագրիր կայքիդ գաղափարը", inputPlaceholder: "Հարցրու KNOWME AI-ին կամ նկարագրիր ստեղծվելիք կայքը…",
            composerHint: "Կարող ես պարզապես զրուցել, հարց տալ կամ խնդրել կայք ստեղծել ու փոփոխել։", privacyNote: "Հարցումները OpenRouter-ի միջոցով ուղարկվում են ընտրված մոդելի մատակարարին։ Մի՛ մուտքագրիր գաղտնաբառեր կամ գաղտնի տվյալներ։",
            blueprintKicker: "ՆԱԽԱԳԾԻ BLUEPRINT", blueprintTitle: "Կառուցվածք, դիզայն և պատկերներ", structureLabel: "ԿԱՅՔԻ ԿԱՌՈՒՑՎԱԾՔ", structureHelp: "AI-ի առաջարկած բաժիններ",
            designControls: "ԴԻԶԱՅՆԻ ԿԱՐԳԱՎՈՐՈՒՄՆԵՐ", designControlsHelp: "Փոխիր կոնցեպտը", styleLabel: "Ոճ", layoutLabel: "Դասավորություն", fontLabel: "Տառատեսակ", motionLabel: "Անիմացիա", primaryColor: "Հիմնական", secondaryColor: "Շեշտադրում",
            applyBlueprint: "Կիրառել նախագծի հայտում", assetsLabel: "ՆԿԱՐՆԵՐ ԵՎ ՎԻԶՈՒԱԼՆԵՐ", assetsHelp: "Վերբեռնիր օրինակներ կամ գեներացրու կոնցեպտ", uploadTitle: "Վերբեռնել հղումային նկարներ", uploadHint: "PNG, JPG կամ WEBP · մինչև 4 նկար · 2 ՄԲ յուրաքանչյուրը",
            uploadPrivacy: "Նկարները կկցվեն նախագծի հայտին և կցուցադրվեն նախադիտման մեջ։ Ընտրված տեքստային մոդելը չի վերլուծում նկարի պիքսելները։", generateImage: "Գեներացնել կոնցեպտային նկար", blueprintFooter: "Դիզայնը կենդանի կոնցեպտ է։ Վերջնական ծավալը կհաստատվի KNOWME Studio-ի հետ։",
            continueBrief: "Անցնել նախագծի մանրամասներին →", detailsKicker: "ՆԱԽԱԳԾԻ ՀԱՅՏ", detailsTitle: "Ստուգիր նախագծի տվյալները", detailsIntro: "AI blueprint-ը կարող է լրացնել հայտի դաշտերը։ Ստուգիր ընտրությունները, լրացրու կապի տվյալները և ուղարկիր հայտը։",
            generating: "Գեներացվում է…", appliedLabel: "Կիրառված է", uploadCount: "հղումային նկար ընտրված", generatingDone: "Անհրաժեշտության դեպքում ներբեռնիր գեներացված նկարը բրաուզերի նախադիտումից։"
        },
        ru: {
            actionPermissionLabel: "РАЗРЕШЕНИЯ ДЕЙСТВИЙ МОДЕЛИ", actionPermissionNote: "Выберите, что выбранная модель может делать в этом проекте сайта.", actionAuto: "Автоматически — чат или работа с сайтом", actionChat: "Только чат — без изменений сайта", actionCreate: "Создать новый сайт", actionEdit: "Изменить текущий сайт", actionCss: "Изменять только существующий CSS", actionNeedsSite: "Сначала создайте предпросмотр сайта. Редактирование станет доступно после первой генерации сайта.",
            vortexKicker: "ОТПРАВКА ПРОЕКТА", vortexTitle: "Отправьте готовый сайт в KNOWME Studio", vortexHelp: "Сгенерированные HTML, CSS, при необходимости JavaScript и данные проекта будут собраны в редактируемый ZIP для KNOWME Studio.", contactName: "Ваше имя *", contactEmail: "Электронная почта *", contactPhone: "Телефон / Telegram (необязательно)", contactCompany: "Компания / бренд (необязательно)", contactDomain: "Предпочитаемый домен (необязательно)", contactConsent: "Я согласен(на), что KNOWME Studio рассмотрит проект и свяжется со мной.", vortexSubmit: "Отправить", vortexSending: "Подготовка и отправка…", vortexNeedDesign: "Сначала опишите сайт в чате AI и дождитесь обновления предпросмотра.", vortexSuccess: "Проект #{id} отправлен в KNOWME Studio. Редактируемый ZIP доступен в Admin Dashboard.", vortexPackageWarning: "Проект получен, но ZIP создать не удалось. Проверьте журнал сервера.", vortexFailure: "Не удалось отправить проект. Проверьте обязательные поля и повторите попытку.",
            agentAccessTitle: "Доступ внешнего AI-агента", agentClaimSent: "Чтобы подключить внешнего AI-помощника, проверьте почту и подтвердите этот проект. После подтверждения вы сможете управлять подключёнными AI-клиентами в KNOWME Integrations.", agentClaimFailed: "Проект принят, но письмо для подтверждения внешнего AI-доступа не удалось отправить. Свяжитесь с KNOWME Studio и укажите номер проекта.", agentManage: "Открыть KNOWME Integrations",
            builderTitle: "Создайте сайт с помощью ИИ",
            builderIntro: "Задавайте вопросы или опишите идею сайта. KNOWME AI создаст или изменит сайт только по вашему запросу.",
            ready: "ГОТОВО", thinking: "KNOWME AI думает…", failed: "Не удалось выполнить запрос. Попробуйте ещё раз.", chatTyping: "KNOWME AI отвечает…", chatFailed: "Сейчас не удалось получить ответ. Попробуйте ещё раз или выберите другую модель.",
            progressHeader: "ЭТАПЫ СОЗДАНИЯ САЙТА", progressIntro: "KNOWME AI готовит ваш сайт. Ниже показаны текущие этапы работы Builder.", progressWorking: "В ПРОЦЕССЕ", progressDone: "ЗАВЕРШЕНО", progressFailed: "ТРЕБУЕТ ВНИМАНИЯ", progressModel: "Выбранная модель",
            progressChatHeader: "ОБРАБОТКА СООБЩЕНИЯ", progressChatIntro: "KNOWME AI обрабатывает ваше сообщение. Ниже показаны этапы подготовки ответа.", progressChatReadTitle: "Читает сообщение", progressChatReadDetail: "Изучает последнее сообщение и контекст беседы.", progressChatUnderstandTitle: "Понимает запрос", progressChatUnderstandDetail: "Определяет смысл вопроса, язык и необходимый тип помощи.", progressChatRequestTitle: "Обращается к выбранной модели", progressChatRequestDetail: "Отправляет беседу выбранной вами AI-модели.", progressChatReplyTitle: "Готовит ответ", progressChatReplyDetail: "Получает ответ модели и подготавливает его для отображения в чате.", progressChatDisclosure: "Это видимые этапы обработки запроса, а не запись скрытых внутренних рассуждений модели.", progressChatCompleted: "На ваше сообщение дан ответ.",
            progressStepBriefTitle: "Изучение вашего описания", progressStepBriefDetail: "Собираем последнее сообщение, цели сайта и контекст уже созданного дизайна.",
            progressStepRequestTitle: "Отправка запроса", progressStepRequestDetail: "Подготавливаем запрос и передаём его выбранной вами AI-модели.",
            progressStepBuildTitle: "Создание сайта", progressStepBuildDetail: "Модель обрабатывает описание, планирует структуру страниц и генерирует HTML/CSS. JavaScript добавляется только тогда, когда он нужен запрошенным функциям.",
            progressStepCheckTitle: "Проверка созданных файлов", progressStepCheckDetail: "Проверяем, что HTML, CSS и необязательный JavaScript проходят проверки безопасности сервера и ограничения размера Builder.",
            progressStepPreviewTitle: "Обновление предпросмотра", progressStepPreviewDetail: "Загружаем те же сгенерированные файлы в изолированный предпросмотр сайта.",
            progressDisclosure: "Это этапы работы Builder, а не запись скрытых внутренних рассуждений модели.", progressCompleted: "Файлы сайта получены, проверены и применены в живом предпросмотре.", progressErrorPrefix: "Не удалось завершить этот этап:", progressInvalidFiles: "В ответе модели нет полных HTML и CSS файлов. Попробуйте ещё раз или выберите другую модель.",
            imageWorking: "Создаём концептуальное изображение…", imageReady: "Изображение создано и добавлено к заявке проекта.", imageAttachFailed: "Изображение видно в предпросмотре, но не удалось прикрепить его к заявке. Загрузите его отдельно или удалите другое изображение.", imageFailed: "Генерация изображений сейчас недоступна.",
            previewKicker: "ЖИВОЙ САЙТ", previewTitle: "Ваш сайт обретает форму", live: "ПРЕДПРОСМОТР",
            previewNote: "Живой предпросмотр сайта · ещё не опубликован", blueprintPending: "Ожидаем первый дизайн", blueprintReady: "Blueprint обновлён",
            structureEmpty: "Структура страниц и план контента появятся после первого ответа AI.", applied: "Blueprint применён к заявке проекта.",
            uploadError: "Выберите до 4 изображений PNG, JPG или WEBP, до 2 МБ каждое (8 МБ всего).", uploading: "Проверяем изображения…", removed: "Удалить изображение",
            addAgentButton: "+ Добавить агента", internalAgentSelect: "ВНУТРЕННИЙ АГЕНТ KNOWME", defaultInternalAgent: "KNOWME AI · без инструментов", connectAgentSite: "Подключить агента к сайту", agentModelChoiceNote: "Подключите ChatGPT, Claude или Grok Build для работы над этим проектом сайта", agentDefaultBadge: "НАЧАТЬ ЗДЕСЬ", threeDPromptTitle: "Укажите AI, как использовать выбранные 3D-модели", threeDPromptHint: "После выбора модели опишите в чате, где её разместить, её масштаб, угол камеры, освещение и движение. Выбранные модели передаются в контекст проекта. Внешний Agent сможет использовать разрешённые ресурсы проекта после авторизации; модели Sketchfab сначала должен импортировать владелец проекта.", agentConnected: "MCP-КЛИЕНТ ПОДКЛЮЧЁН", agentAuthorized: "MCP РАЗРЕШЁН · ОЖИДАЕТСЯ ПЕРВЫЙ ЗАПРОС", agentConnectedShort: "Подключён", agentAuthorizedShort: "Разрешён", agentProjectVerified: "ДОСТУП К ПРОЕКТУ ПОДТВЕРЖДЁН", agentConnectedProject: "Доступ к проекту", agentNoActiveClient: "Проект подтверждён · активного AI-клиента пока нет", manageAgents: "Управление агентами ↗", agentApprovalTitle: "Подтвердите изменения проекта", agentApprovalLead: "Агент предлагает выполнить запись в проект #{project}. Перед продолжением проверьте точные аргументы инструмента.", agentApprovalDetails: "Показать точные данные действия", agentApprove: "Подтвердить и продолжить", agentReject: "Отклонить", agentApprovalRunning: "Выполняется подтверждённое действие…", agentApprovalRejecting: "Действие отклоняется…", agentApprovalNext: "Агент запросил ещё одно подтверждение.", agentApprovalRejected: "Отклонено. Запись не выполнялась.", agentApprovalCompleted: "Подтверждённое действие выполнено.", agentCompletedActions: "Выполненные действия инструментов",
            agentGuideTitle: "Как получить именно тот сайт, который вам нужен", agentGuideIntro: "Дайте KNOWME AI полное техническое задание: что создать, для кого, какие разделы нужны, как должны работать взаимодействия и чего следует избегать. Не просите только добавить пару кнопок — опишите весь работающий сайт.", agentGuideStructure: "Цель и аудитория: расскажите о бизнесе, целевых посетителях, страницах, разделах каждой страницы и необходимом содержании.", agentGuideDesign: "Визуальное направление: приложите ссылки или изображения-примеры, укажите цвета, типографику, компоновку, адаптивность и требования доступности.", agentGuideInteractions: "Поведение: точно укажите, что должна делать каждая кнопка, ссылка, форма, фильтр и меню. Требуйте рабочую навигацию, проверку данных и адаптивные состояния, а не декоративные кнопки без действий. Отдельно укажите, что нельзя менять.", agentGuideThreeD: "Three.js и 3D: опишите объект, сцену, масштаб, положение, камеру, освещение и анимацию. Попросите создать настоящую интерактивную сцену Three.js, а не просто статичное изображение. Выберите разрешённые модели из библиотеки KNOWME 3D или Sketchfab ниже; авторизованный агент сможет использовать их в этом проекте.", agentGuideExample: "Пример: «Создай полноценный адаптивный сайт для моего бренда со страницами Главная, Услуги и Контакты. Сделай все CTA-кнопки рабочими. Добавь интерактивную продуктовую сцену Three.js и используй выбранную ниже 3D-модель».",
            free3dAssets: "БИБЛИОТЕКА 3D-МОДЕЛЕЙ", free3dAssetsHelp: "Выберите до 12 моделей с проверенной лицензией для вашего сайта", knowmeSketchfabNote: "Модели KNOWME доступны сразу. Для импорта моделей Sketchfab владелец проекта должен подключить свой аккаунт Sketchfab и подтвердить лицензию модели.", noKnowmeAssetsNote: "Дополнительные 3D-модели KNOWME пока недоступны. Ниже можно выполнить поиск на Sketchfab.", modelSourceAttribution: "Источник модели и указание авторства ↗", sketchfabTitle: "Каталог 3D-моделей Sketchfab", sketchfabIntro: "Ищите доступные для скачивания модели CC0 / CC Attribution или вставьте ссылку на модель Sketchfab.", sketchfabOpen: "Открыть Sketchfab ↗", sketchfabSearchLabel: "Название модели или ссылка Sketchfab", sketchfabSearchPlaceholder: "например: планета, архитектура, стул…", sketchfabSearchButton: "Найти модели", sketchfabPolicy: "Здесь отображаются только скачиваемые модели с лицензиями, разрешающими подтверждённое коммерческое использование. Для импорта требуется вход в Sketchfab после подтверждения электронной почты проекта.", sketchfabAttributionNote: "Модели Sketchfab не копируются из публичного просмотрщика. Владелец проекта входит в Sketchfab, импортирует подходящие файлы, а сведения об авторе и лицензии сохраняются на опубликованном сайте.",
                        send: "Отправить", modelLabel: "ДВИЖОК AI-ДИЗАЙНА", modelNote: "Доступные модели · доступность и ограничения могут меняться", chatTitle: "KNOWME AI", chatSubtitle: "Ваш партнёр по дизайну",
            welcome: "Здравствуйте! Я могу отвечать на вопросы, обсуждать идеи или создавать и изменять сайт по вашему запросу. Чем могу помочь?",
            suggestBusiness: "Сайт компании", suggestPortfolio: "Портфолио", suggestFuturistic: "Футуристический лендинг", inputLabel: "Задайте вопрос или опишите сайт", inputPlaceholder: "Задайте вопрос KNOWME AI или опишите сайт для создания…",
            composerHint: "Общайтесь, задавайте вопросы или просите создать и изменить сайт.", privacyNote: "Запросы через OpenRouter отправляются выбранному поставщику модели. Не вводите пароли и конфиденциальные данные.",
            blueprintKicker: "ПЛАН ПРОЕКТА", blueprintTitle: "Структура, дизайн и материалы", structureLabel: "СТРУКТУРА САЙТА", structureHelp: "Предложенные AI-разделы",
            designControls: "НАСТРОЙКИ ДИЗАЙНА", designControlsHelp: "Настройте концепцию", styleLabel: "Стиль", layoutLabel: "Макет", fontLabel: "Типографика", motionLabel: "Анимация", primaryColor: "Основной", secondaryColor: "Акцент",
            applyBlueprint: "Применить к заявке", assetsLabel: "ИЗОБРАЖЕНИЯ И ВИЗУАЛЫ", assetsHelp: "Загрузите референсы или создайте концепцию", uploadTitle: "Загрузить изображения-референсы", uploadHint: "PNG, JPG или WEBP · до 4 изображений · 2 МБ каждое",
            uploadPrivacy: "Изображения прикрепляются к заявке и показываются в предпросмотре. Выбранная текстовая модель не анализирует пиксели изображений.", generateImage: "Создать концепт-изображение", blueprintFooter: "Это живая концепция. Финальный объём проекта подтверждается с KNOWME Studio.",
            continueBrief: "Перейти к данным проекта →", detailsKicker: "ЗАЯВКА ПРОЕКТА", detailsTitle: "Проверьте данные проекта", detailsIntro: "AI blueprint может заполнить поля заявки. Проверьте выбор, укажите контакты и отправьте запрос.",
            generating: "Создаём…", appliedLabel: "Применено", uploadCount: "изображений-референсов выбрано", generatingDone: "При необходимости скачайте сгенерированное изображение из предпросмотра браузера."
        }
    };

    Object.assign(copy.en, {
        agentConnectionError: "MCP connection error · retry from the external client", agentConnectionErrorShort: "Connection error",
        agentCancelTask: "Cancel run", agentCancelRequested: "Cancellation requested. The current tool action may finish.",
        agentCancelled: "Task cancelled. No further actions will run.", agentThinking: "Thinking", agentSelectingTools: "Selecting tools",
        agentExecutingTool: "Executing tool", agentWaitingApproval: "Waiting for approval", agentValidatingResult: "Validating result",
        agentTaskCompleted: "Completed", agentTaskFailed: "Failed", agentExecutionTitle: "Agent execution",
        agentOperationCompleted: "Completed", agentOperationFailed: "Failed"
    });
    Object.assign(copy.hy, {
        agentConnectionError: "MCP կապի սխալ · կրկին փորձեք արտաքին հաճախորդից", agentConnectionErrorShort: "Կապի սխալ",
        agentCancelTask: "Չեղարկել առաջադրանքը", agentCancelRequested: "Չեղարկումը հարցված է։ Ընթացիկ գործիքի գործողությունը կարող է ավարտվել։",
        agentCancelled: "Առաջադրանքը չեղարկվել է։ Հաջորդ գործողություններ չեն կատարվի։", agentThinking: "Մտածում է", agentSelectingTools: "Ընտրում է գործիքները",
        agentExecutingTool: "Կատարում է գործիքը", agentWaitingApproval: "Սպասում է հաստատման", agentValidatingResult: "Ստուգում է արդյունքը",
        agentTaskCompleted: "Ավարտված է", agentTaskFailed: "Չհաջողվեց", agentExecutionTitle: "Գործակալի կատարումը",
        agentOperationCompleted: "Ավարտված է", agentOperationFailed: "Չհաջողվեց"
    });
    Object.assign(copy.ru, {
        agentConnectionError: "Ошибка соединения MCP · повторите попытку во внешнем клиенте", agentConnectionErrorShort: "Ошибка соединения",
        agentCancelTask: "Отменить задачу", agentCancelRequested: "Запрошена отмена. Текущее действие инструмента может завершиться.",
        agentCancelled: "Задача отменена. Новые действия не будут выполняться.", agentThinking: "Думает", agentSelectingTools: "Выбирает инструменты",
        agentExecutingTool: "Выполняет инструмент", agentWaitingApproval: "Ожидает подтверждения", agentValidatingResult: "Проверяет результат",
        agentTaskCompleted: "Завершено", agentTaskFailed: "Не удалось выполнить", agentExecutionTitle: "Работа агента",
        agentOperationCompleted: "Выполнено", agentOperationFailed: "Ошибка"
    });

    function detectLanguage() {
        const candidate = (document.documentElement.lang || "en").slice(0, 2).toLowerCase();
        return ["en", "hy", "ru"].includes(candidate) ? candidate : "en";
    }
    let langCode = detectLanguage();
    const t = (key) => copy[langCode]?.[key] || copy.en[key] || key;
    const starterDesignText = {
        en: {
            brand: "Your Brand",
            title: "Your next digital experience starts here.",
            subtitle: "A considered, responsive website shaped around your goals.",
            cta: "Explore more",
            summary: "A responsive website with a clear hero section, focused navigation and practical content sections.",
            sections: [
                { title: "About", description: "Introduce the brand and explain what makes it useful." },
                { title: "Services", description: "Present the main services with clear benefits." },
                { title: "Contact", description: "Give visitors a simple and accessible way to get in touch." }
            ]
        },
        hy: {
            brand: "Քո բրենդը",
            title: "Քո հաջորդ թվային փորձառությունը սկսվում է այստեղ։",
            subtitle: "Ժամանակակից և հարմարեցվող կայք՝ կառուցված քո նպատակների շուրջ։",
            cta: "Իմանալ ավելին",
            summary: "Հարմարեցվող կայք՝ հստակ գլխավոր բաժնով, պարզ նավիգացիայով և նպատակային բովանդակությամբ։",
            sections: [
                { title: "Մեր մասին", description: "Ներկայացնել բրենդը և դրա արժեքը։" },
                { title: "Ծառայություններ", description: "Ներկայացնել հիմնական ծառայությունները և դրանց առավելությունները։" },
                { title: "Կապ", description: "Այցելուներին տրամադրել կապ հաստատելու պարզ ուղի։" }
            ]
        },
        ru: {
            brand: "Ваш бренд",
            title: "Ваш следующий цифровой проект начинается здесь.",
            subtitle: "Современный адаптивный сайт, созданный вокруг ваших целей.",
            cta: "Подробнее",
            summary: "Адаптивный сайт с ясным первым экраном, понятной навигацией и полезными разделами.",
            sections: [
                { title: "О компании", description: "Представить бренд и объяснить его ценность." },
                { title: "Услуги", description: "Показать основные услуги и их преимущества." },
                { title: "Контакты", description: "Предложить посетителям простой способ связаться." }
            ]
        }
    }[langCode];

    function applyBuilderTranslations() {
        root.querySelectorAll("[data-sp-ai-i18n]").forEach((node) => {
            const key = node.dataset.spAiI18n;
            if (t(key)) node.textContent = t(key);
        });
        root.querySelectorAll("[data-sp-ai-placeholder]").forEach((node) => {
            const key = node.dataset.spAiPlaceholder;
            if (t(key)) node.placeholder = t(key);
        });
        refreshCustomSelect(actionModeSelect);
    }

    applyBuilderTranslations();
    if ("MutationObserver" in window) {
        new MutationObserver(() => {
            const nextLanguage = detectLanguage();
            if (nextLanguage === langCode) return;
            langCode = nextLanguage;
            applyBuilderTranslations();
            renderBlueprint();
            renderPreview();
            if (blueprintState) blueprintState.textContent = t("blueprintReady");
        }).observe(document.documentElement, {
            attributes: true,
            attributeFilter: ["lang"]
        });
    }

    const validEnums = {
        website_type: ["business", "portfolio", "ecommerce", "landing", "webapp", "other"],
        website_goal: ["leads", "sales", "booking", "personal-brand", "information", "other"],
        design_style: ["modern", "minimal", "corporate", "luxury", "creative", "futuristic", "reference"],
        layout_style: ["balanced", "editorial", "grid", "immersive"],
        font_style: ["modern", "geometric", "editorial", "technical"],
        animation_level: ["subtle", "expressive", "none"],
        pages_scope: ["one", "3-5", "6-10", "10-plus", "unsure"],
        required_pages: ["home", "about", "services", "projects", "pricing", "blog", "contact", "faq", "shop", "other"],
        features: ["contact-form", "accounts", "admin-panel", "payments", "booking", "multilingual", "blog", "search", "newsletter", "api", "seo", "animations", "chat"]
    };

    let conversation = [];
    let design = {
        brand_name: starterDesignText.brand,
        hero_title: starterDesignText.title,
        hero_subtitle: starterDesignText.subtitle,
        cta_label: starterDesignText.cta,
        website_type: "business",
        website_goal: "information",
        design_style: "modern",
        layout_style: "balanced",
        font_style: "modern",
        animation_level: "subtle",
        pages_scope: "3-5",
        primary_color: "#5a9cff",
        secondary_color: "#a17bff",
        required_pages: ["home", "about", "services", "contact"],
        features: ["contact-form", "seo"],
        sections: starterDesignText.sections,
        blueprint_summary: starterDesignText.summary,
        visual_prompt: "A premium abstract website hero visual, modern composition, refined lighting, no text, no logos."
    };

    let generatedImageDataUrl = "";
    let isSending = false;
    let isSubmitting = false;
    let submissionComplete = false;
    let hasAiDesign = false;
    let currentPreviewHtml = "";
    let currentSite = { html: "", css: "", js: "" };

    function syncActionModeAvailability() {
        if (!actionModeSelect) return;
        const hasCurrentSite = Boolean(currentSite.html);
        for (const value of ["edit", "css"]) {
            const option = Array.from(actionModeSelect.options).find((item) => item.value === value);
            if (option) option.disabled = !hasCurrentSite;
        }
        if (!hasCurrentSite && ["edit", "css"].includes(actionModeSelect.value)) {
            actionModeSelect.value = "auto";
        }
        refreshCustomSelect(actionModeSelect);
    }

    syncActionModeAvailability();

    function initBuilderButtonThreeFx() {
        const buttons = root.querySelectorAll(
            ".sp-ai-send-button, .sp-ai-primary-button, .sp-ai-image-button, " +
            ".sp-vortex-submit, .sp-ai-suggestions button, .sp-preview-device-switch button"
        );
        if (!buttons.length || builderReducedMotion || !THREE?.WebGLRenderer) return;

        let renderer = null;
        let scene = null;
        let camera = null;
        let geometry = null;
        let material = null;
        let positionAttribute = null;
        let colorAttribute = null;
        let animationFrame = 0;
        let previousFrame = 0;
        let canvas = null;
        let resizeObserver = null;
        const particles = [];
        const particleLimit = builderLowPower ? 42 : 84;
        const positions = new Float32Array(particleLimit * 3);
        const colors = new Float32Array(particleLimit * 3);

        function triggerCssFallback(button) {
            button.classList.remove("sp-ai-button-burst");
            button.addEventListener("animationend", () => {
                button.classList.remove("sp-ai-button-burst");
            }, { once: true });
            window.requestAnimationFrame(() => {
                if (button.isConnected) button.classList.add("sp-ai-button-burst");
            });
        }

        function resizeRenderer() {
            if (!renderer || !camera) return;
            const width = Math.max(1, root.clientWidth);
            const height = Math.max(1, root.clientHeight);
            renderer.setSize(width, height, false);
            camera.left = -width / 2;
            camera.right = width / 2;
            camera.top = height / 2;
            camera.bottom = -height / 2;
            camera.updateProjectionMatrix();
        }

        function createRenderer() {
            if (renderer) return true;
            try {
                canvas = document.createElement("canvas");
                canvas.className = "sp-ai-button-fx-canvas";
                canvas.setAttribute("aria-hidden", "true");
                root.appendChild(canvas);

                renderer = new THREE.WebGLRenderer({
                    canvas,
                    alpha: true,
                    antialias: false,
                    powerPreference: "low-power",
                });
                renderer.setPixelRatio(Math.min(1.35, window.devicePixelRatio || 1));
                renderer.setClearColor(0x000000, 0);

                scene = new THREE.Scene();
                camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0.1, 20);
                camera.position.z = 10;

                geometry = new THREE.BufferGeometry();
                positionAttribute = new THREE.BufferAttribute(positions, 3);
                colorAttribute = new THREE.BufferAttribute(colors, 3);
                geometry.setAttribute("position", positionAttribute);
                geometry.setAttribute("color", colorAttribute);
                geometry.setDrawRange(0, 0);

                material = new THREE.PointsMaterial({
                    size: builderLowPower ? 2.1 : 2.8,
                    sizeAttenuation: false,
                    vertexColors: true,
                    transparent: true,
                    opacity: 0.9,
                    depthWrite: false,
                    blending: THREE.AdditiveBlending,
                });
                scene.add(new THREE.Points(geometry, material));
                resizeRenderer();

                if ("ResizeObserver" in window) {
                    resizeObserver = new ResizeObserver(resizeRenderer);
                    resizeObserver.observe(root);
                } else {
                    window.addEventListener("resize", resizeRenderer, { passive: true });
                }
                return true;
            } catch {
                renderer?.dispose();
                renderer = null;
                canvas?.remove();
                canvas = null;
                return false;
            }
        }

        function emitBurst(button) {
            const bounds = button.getBoundingClientRect();
            const rootBounds = root.getBoundingClientRect();
            const originX = bounds.left + bounds.width / 2 - rootBounds.left - rootBounds.width / 2;
            const originY = rootBounds.height / 2 - (bounds.top + bounds.height / 2 - rootBounds.top);
            const count = builderLowPower ? 12 : 22;
            const palette = [0xff4a66, 0x57aaff, 0xf3f8ff];

            for (let index = 0; index < count; index += 1) {
                const angle = (Math.PI * 2 * index) / count + (Math.random() - 0.5) * 0.38;
                const speed = 45 + Math.random() * (builderLowPower ? 75 : 125);
                particles.push({
                    x: originX,
                    y: originY,
                    vx: Math.cos(angle) * speed,
                    vy: Math.sin(angle) * speed,
                    life: 0.42 + Math.random() * 0.34,
                    maxLife: 0.76,
                    color: new THREE.Color(palette[index % palette.length]),
                });
            }

            if (particles.length > particleLimit) {
                particles.splice(0, particles.length - particleLimit);
            }
            if (!animationFrame) {
                previousFrame = 0;
                animationFrame = window.requestAnimationFrame(animate);
            }
        }

        function animate(now) {
            animationFrame = 0;
            if (!renderer || !scene || !camera || document.hidden) return;

            const delta = previousFrame
                ? Math.min((now - previousFrame) / 1000, 0.04)
                : 1 / 60;
            previousFrame = now;

            let visibleCount = 0;
            let opacityTotal = 0;
            for (let index = particles.length - 1; index >= 0; index -= 1) {
                const particle = particles[index];
                particle.life -= delta;
                if (particle.life <= 0) {
                    particles.splice(index, 1);
                    continue;
                }

                particle.x += particle.vx * delta;
                particle.y += particle.vy * delta;
                particle.vx *= 0.975;
                particle.vy *= 0.975;

                const offset = visibleCount * 3;
                const fade = Math.max(0, particle.life / particle.maxLife);
                positions[offset] = particle.x;
                positions[offset + 1] = particle.y;
                positions[offset + 2] = 0;
                colors[offset] = particle.color.r * fade;
                colors[offset + 1] = particle.color.g * fade;
                colors[offset + 2] = particle.color.b * fade;
                opacityTotal += fade;
                visibleCount += 1;
            }

            positionAttribute.needsUpdate = true;
            colorAttribute.needsUpdate = true;
            geometry.setDrawRange(0, visibleCount);
            material.opacity = visibleCount ? Math.min(0.92, opacityTotal / visibleCount) : 0;
            renderer.render(scene, camera);

            if (particles.length) {
                animationFrame = window.requestAnimationFrame(animate);
            } else {
                previousFrame = 0;
                renderer.clear();
            }
        }

        buttons.forEach((button) => {
            button.addEventListener("click", () => {
                if (button.disabled) return;
                triggerCssFallback(button);
                if (createRenderer()) emitBurst(button);
            });
        });

        document.addEventListener("visibilitychange", () => {
            if (!document.hidden && particles.length && !animationFrame) {
                previousFrame = 0;
                animationFrame = window.requestAnimationFrame(animate);
            }
        });

        window.addEventListener("pagehide", () => {
            if (animationFrame) window.cancelAnimationFrame(animationFrame);
            resizeObserver?.disconnect();
            if (!resizeObserver) window.removeEventListener("resize", resizeRenderer);
            geometry?.dispose();
            material?.dispose();
            renderer?.dispose();
            canvas?.remove();
        }, { once: true });
    }

    function escapeHtml(value) {
        return String(value ?? "").replace(/[&<>"']/g, (character) => ({
            "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
        })[character]);
    }

    function validColor(value, fallback) {
        return typeof value === "string" && /^#[0-9a-fA-F]{6}$/.test(value) ? value : fallback;
    }

    function currentFormContext() {
        const read = (name) => (
            projectForm.querySelector(`input[type="radio"][name="${name}"]:checked`)?.value
            || projectForm.querySelector(`input[type="hidden"][name="${name}"]`)?.value
            || ""
        );
        const get = (name) => projectForm.elements[name]?.value?.trim?.() || "";
        const knowmeModels = Array.from(document.querySelectorAll('input[name="selected_3d_models"]:checked'))
            .slice(0, 12)
            .map((input) => ({
                id: String(input.value || "").slice(0, 80),
                title: input.closest(".sp-ai-3d-asset-card")?.querySelector("strong")?.textContent?.trim().slice(0, 160) || "Selected KNOWME 3D model",
                provider: "knowme"
            }));
        const sketchfabModels = Array.from(document.querySelectorAll("#spSketchfabSelected .kn-sketchfab-selected-chip"))
            .slice(0, Math.max(0, 12 - knowmeModels.length))
            .map((chip) => ({
                id: `sketchfab-${String(chip.dataset.sketchfabUid || "").slice(0, 32)}`,
                title: chip.querySelector("span")?.textContent?.trim().slice(0, 160) || "Selected Sketchfab model",
                provider: "sketchfab"
            }))
            .filter((item) => /^sketchfab-[a-f0-9]{32}$/.test(item.id));
        return {
            website_type: read("website_type"),
            website_goal: read("website_goal"),
            design_style: read("design_style"),
            layout_style: read("layout_style"),
            font_style: read("font_style"),
            animation_level: read("animation_level"),
            pages_scope: read("pages_scope"),
            preferred_domain: get("preferred_domain"),
            company: get("company"),
            target_audience: get("target_audience"),
            description: get("description"),
            selected_3d_models: [...knowmeModels, ...sketchfabModels].slice(0, 12)
        };
    }

    function scrollChatHistoryToLatest(behavior = "smooth") {
        if (!messagesNode) return;
        const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
        window.requestAnimationFrame(() => {
            // Scroll the dedicated message viewport only; never move the document.
            messagesNode.scrollTo({
                top: messagesNode.scrollHeight,
                behavior: reducedMotion ? "auto" : behavior
            });
        });
    }

    function addMessage(role, text, extra = "") {
        if (!messagesNode) return;
        const article = document.createElement("article");
        article.className = `sp-ai-message ${role === "user" ? "sp-ai-message-user" : "sp-ai-message-assistant"}${extra ? ` ${extra}` : ""}`;
        const avatar = document.createElement("span");
        avatar.className = "sp-ai-message-avatar";
        avatar.textContent = role === "user" ? "YOU" : "K";
        const bubble = document.createElement("div");
        bubble.className = "sp-ai-message-bubble";
        const label = document.createElement("strong");
        label.textContent = role === "user" ? "YOU" : "KNOWME AI";
        const paragraph = document.createElement("p");
        paragraph.dataset.sp3dLiquidText = "words";
        paragraph.textContent = String(text || "");
        bubble.append(label, paragraph);
        article.append(avatar, bubble);
        messagesNode.appendChild(article);
        scrollChatHistoryToLatest("smooth");
        return article;
    }

    function createChatTypingMessage() {
        // Ordinary chat gets a compact typing bubble, never the website-build
        // progress card. It is removed as soon as the reply or an error arrives.
        const article = addMessage("assistant", t("chatTyping"), "sp-ai-message-typing");
        if (!article) return null;
        article.setAttribute("aria-busy", "true");
        return {
            remove() {
                article.remove();
            },
            fail() {
                article.remove();
                addMessage("assistant", t("chatFailed"), "sp-ai-message-error");
            }
        };
    }

    function createProgressMessage(mode = "build") {
        const isChatMode = mode === "chat";
        const article = addMessage(
            "assistant",
            t(isChatMode ? "progressChatIntro" : "progressIntro"),
            `sp-ai-message-progress${isChatMode ? " sp-ai-message-progress-chat" : ""}`
        );
        if (!article) return null;

        const bubble = article.querySelector(".sp-ai-message-bubble");
        const summary = article.querySelector(".sp-ai-message-bubble > p");
        if (!bubble || !summary) return null;
        summary.classList.add("sp-ai-progress-summary");

        const panel = document.createElement("section");
        panel.className = `sp-ai-progress-panel${isChatMode ? " is-chat-progress" : " is-website-progress"}`;
        panel.setAttribute("aria-label", t(isChatMode ? "progressChatHeader" : "progressHeader"));

        const heading = document.createElement("div");
        heading.className = "sp-ai-progress-heading";
        const title = document.createElement("span");
        title.className = "sp-ai-progress-title";
        title.textContent = t(isChatMode ? "progressChatHeader" : "progressHeader");
        const state = document.createElement("span");
        state.className = "sp-ai-progress-state is-working";
        state.setAttribute("aria-live", "polite");
        state.setAttribute("aria-atomic", "true");
        state.textContent = t("progressWorking");
        heading.append(title, state);

        const model = document.createElement("p");
        model.className = "sp-ai-progress-model";
        const selectedModel = modelSelect?.selectedOptions?.[0]?.textContent?.trim();
        model.textContent = selectedModel ? `${t("progressModel")}: ${selectedModel}` : t("progressModel");

        const stageDefinitions = isChatMode
            ? [
                ["progressChatReadTitle", "progressChatReadDetail"],
                ["progressChatUnderstandTitle", "progressChatUnderstandDetail"],
                ["progressChatRequestTitle", "progressChatRequestDetail"],
                ["progressChatReplyTitle", "progressChatReplyDetail"]
            ]
            : [
                ["progressStepBriefTitle", "progressStepBriefDetail"],
                ["progressStepRequestTitle", "progressStepRequestDetail"],
                ["progressStepBuildTitle", "progressStepBuildDetail"],
                ["progressStepCheckTitle", "progressStepCheckDetail"],
                ["progressStepPreviewTitle", "progressStepPreviewDetail"]
            ];
        const list = document.createElement("ol");
        list.className = "sp-ai-progress-steps";
        const entries = stageDefinitions.map(([titleKey, detailKey], index) => {
            const item = document.createElement("li");
            item.className = "sp-ai-progress-step";
            item.dataset.state = "pending";

            const marker = document.createElement("span");
            marker.className = "sp-ai-progress-marker";
            marker.setAttribute("aria-hidden", "true");
            marker.textContent = String(index + 1).padStart(2, "0");

            const content = document.createElement("div");
            content.className = "sp-ai-progress-content";
            const stepTitle = document.createElement("strong");
            stepTitle.textContent = t(titleKey);
            const detail = document.createElement("p");
            detail.textContent = t(detailKey);
            content.append(stepTitle, detail);
            item.append(marker, content);
            list.appendChild(item);
            return item;
        });

        const disclosure = document.createElement("p");
        disclosure.className = "sp-ai-progress-disclosure";
        disclosure.textContent = t(isChatMode ? "progressChatDisclosure" : "progressDisclosure");
        panel.append(heading, model, list, disclosure);
        bubble.appendChild(panel);

        let activeIndex = 0;
        let finished = false;

        function renderStates() {
            entries.forEach((item, index) => {
                let stepState = "pending";
                if (finished || index < activeIndex) stepState = "done";
                else if (index === activeIndex) stepState = "active";
                item.dataset.state = stepState;
                if (stepState === "done") item.querySelector(".sp-ai-progress-marker").textContent = "✓";
                else item.querySelector(".sp-ai-progress-marker").textContent = String(index + 1).padStart(2, "0");
                if (stepState === "active") item.setAttribute("aria-current", "step");
                else item.removeAttribute("aria-current");
            });
            scrollChatHistoryToLatest("smooth");
        }

        return {
            remove() {
                article.remove();
            },
            setActive(index) {
                if (finished) return;
                activeIndex = Math.max(0, Math.min(entries.length - 1, index));
                state.className = "sp-ai-progress-state is-working";
                state.textContent = t("progressWorking");
                renderStates();
            },
            complete() {
                finished = true;
                activeIndex = entries.length;
                entries.forEach((item) => {
                    item.dataset.state = "done";
                    item.querySelector(".sp-ai-progress-marker").textContent = "✓";
                    item.removeAttribute("aria-current");
                });
                article.classList.add("is-complete");
                state.className = "sp-ai-progress-state is-done";
                state.textContent = t("progressDone");
                summary.textContent = t(isChatMode ? "progressChatCompleted" : "progressCompleted");
                scrollChatHistoryToLatest("smooth");
            },
            fail(message) {
                if (finished) return;
                const active = entries[Math.max(0, Math.min(entries.length - 1, activeIndex))];
                if (active) {
                    active.dataset.state = "error";
                    active.removeAttribute("aria-current");
                    active.querySelector(".sp-ai-progress-marker").textContent = "!";
                }
                state.className = "sp-ai-progress-state is-failed";
                state.textContent = t("progressFailed");
                summary.textContent = t("progressErrorPrefix");
                const error = document.createElement("p");
                error.className = "sp-ai-progress-error";
                error.textContent = String(message || t("failed"));
                panel.appendChild(error);
                article.classList.add("has-error");
                scrollChatHistoryToLatest("smooth");
            }
        };
    }

    function normalizeDesign(incoming) {
        if (!incoming || typeof incoming !== "object") return null;
        const next = { ...design };
        for (const key of ["website_type", "website_goal", "design_style", "layout_style", "font_style", "animation_level", "pages_scope"]) {
            if (validEnums[key].includes(incoming[key])) next[key] = incoming[key];
        }
        for (const key of ["brand_name", "hero_title", "hero_subtitle", "cta_label", "blueprint_summary", "visual_prompt"]) {
            if (typeof incoming[key] === "string" && incoming[key].trim()) next[key] = incoming[key].trim().slice(0, key === "visual_prompt" ? 700 : 700);
        }
        next.primary_color = validColor(incoming.primary_color, next.primary_color);
        next.secondary_color = validColor(incoming.secondary_color, next.secondary_color);
        for (const key of ["required_pages", "features"]) {
            if (Array.isArray(incoming[key])) {
                next[key] = [...new Set(incoming[key].filter((item) => validEnums[key].includes(item)))].slice(0, key === "required_pages" ? 10 : 13);
            }
        }
        if (Array.isArray(incoming.sections)) {
            next.sections = incoming.sections.slice(0, 5).filter((item) => item && typeof item === "object").map((item) => ({
                title: String(item.title || "Section").slice(0, 70),
                description: String(item.description || "").slice(0, 180)
            }));
        }
        return next;
    }

    function normalizeWebsiteFiles(value) {
        if (!value || typeof value !== "object") return null;
        if (typeof value.html !== "string" || !value.html.trim()) return null;
        if (typeof value.css !== "string" || !value.css.trim()) return null;
        const jsCode = typeof value.js === "string" ? value.js : "";
        const totalLength = value.html.length + value.css.length + jsCode.length;
        if (value.html.length > 65000 || value.css.length > 80000 || jsCode.length > 30000 || totalLength > 160000) {
            return null;
        }
        return {
            html: value.html,
            css: value.css,
            js: jsCode
        };
    }

    function canSubmitStartProject({ hasAiDesign, currentSite, conversation, isSubmitting, submissionComplete }) {
        return Boolean(
            !isSubmitting
            && !submissionComplete
            && hasAiDesign
            && normalizeWebsiteFiles(currentSite)
            && Array.isArray(conversation)
            && conversation.some((item) => item && item.role === "user")
        );
    }

    function syncVortexSubmitState() {
        if (!vortexButton) return;
        vortexButton.disabled = !canSubmitStartProject({
            hasAiDesign,
            currentSite,
            conversation,
            isSubmitting,
            submissionComplete
        });
    }

    function renderGeneratedSitePreview() {
        if (!previewFrame || !currentSite.html) return;

        const primary = validColor(design.primary_color, "#5a9cff");
        const secondary = validColor(design.secondary_color, "#a17bff");
        const previewLanguage = ["en", "hy", "ru"].includes(langCode) ? langCode : "en";
        const css = currentSite.css.replace(/<\/style/gi, "<\\/style");
        const script = currentSite.js.replace(/<\/script/gi, "<\\/script");
        const scriptTag = script ? `<script>${script}<\/script>` : "";
        const documentHtml = `<!doctype html>
<html lang="${previewLanguage}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data: blob:; media-src data: blob:; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; connect-src 'none'; form-action 'none'; object-src 'none'; base-uri 'none'">
<style>${css}</style>
<style>:root{--brand-primary:${primary};--brand-accent:${secondary}}</style>
</head>
<body>${currentSite.html}${scriptTag}</body>
</html>`;

        currentPreviewHtml = documentHtml;
        previewFrame.setAttribute("sandbox", "allow-scripts");
        previewFrame.srcdoc = documentHtml;
        const domain = projectForm.elements.preferred_domain?.value?.trim();
        if (previewUrl) previewUrl.textContent = domain || "your-domain.com";
    }

    function renderPreview() {
        if (!previewFrame) return;
        if (currentSite.html) {
            renderGeneratedSitePreview();
            return;
        }

        const waitingCopy = {
            en: "Your generated website will appear here after the first AI response.",
            hy: "Առաջին AI պատասխանից հետո այստեղ կհայտնվի գեներացված կայքը։",
            ru: "После первого ответа ИИ здесь появится сгенерированный сайт."
        }[langCode] || "Your generated website will appear here after the first AI response.";

        const documentHtml = `<!doctype html>
<html lang="${["en", "hy", "ru"].includes(langCode) ? langCode : "en"}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; img-src data:; connect-src 'none'; form-action 'none'; base-uri 'none'">
<style>
*{box-sizing:border-box}
html,body{min-height:100%;margin:0}
body{display:grid;min-height:100vh;place-items:center;padding:28px;background:#0b1526;color:#dce9fb;font:500 14px/1.7 Inter,Arial,sans-serif}
main{max-width:440px;text-align:center}
span{display:block;margin-bottom:12px;color:#76b7ff;font-size:10px;font-weight:800;letter-spacing:.2em;text-transform:uppercase}
p{margin:0;color:#a8bad3}
</style>
</head>
<body><main><span>KNOWME AI WEBSITE BUILDER</span><p>${escapeHtml(waitingCopy)}</p></main></body>
</html>`;

        currentPreviewHtml = "";
        previewFrame.setAttribute("sandbox", "allow-scripts");
        previewFrame.srcdoc = documentHtml;
        const domain = projectForm.elements.preferred_domain?.value?.trim();
        if (previewUrl) previewUrl.textContent = domain || "your-domain.com";
    }

    function renderBlueprint() {
        if (blueprintSummary) blueprintSummary.textContent = design.blueprint_summary || t("structureEmpty");
        if (blueprintSections) {
            blueprintSections.replaceChildren();
            (design.sections || []).slice(0, 5).forEach((section) => {
                const chip = document.createElement("span");
                chip.className = "sp-ai-section-chip";
                chip.textContent = section.title;
                chip.title = section.description;
                blueprintSections.appendChild(chip);
            });
        }
        if (blueprintState) blueprintState.textContent = t("blueprintReady");
        if (controls.style) controls.style.value = design.design_style;
        if (controls.layout) controls.layout.value = design.layout_style;
        if (controls.font) controls.font.value = design.font_style;
        if (controls.motion) controls.motion.value = design.animation_level;
        [controls.style, controls.layout, controls.font, controls.motion].forEach(refreshCustomSelect);
        if (controls.primary) controls.primary.value = design.primary_color;
        if (controls.secondary) controls.secondary.value = design.secondary_color;
    }

    function setFieldValue(name, value) {
        const field = projectForm.elements[name];
        if (field && "value" in field) field.value = value;
    }

    function updateFromControls() {
        design.design_style = controls.style?.value || design.design_style;
        design.layout_style = controls.layout?.value || design.layout_style;
        design.font_style = controls.font?.value || design.font_style;
        design.animation_level = controls.motion?.value || design.animation_level;
        design.primary_color = validColor(controls.primary?.value, design.primary_color);
        design.secondary_color = validColor(controls.secondary?.value, design.secondary_color);
        renderPreview();
    }

    function classifyBuilderIntent(message) {
        const value = String(message || "")
            .normalize("NFKC")
            .toLocaleLowerCase()
            .replace(/[’‘]/g, "'")
            .replace(/\s+/g, " ")
            .trim();
        if (!value) return "chat";

        const simpleGreeting = value
            .replace(/[\s!?.։՝،,;:]+/g, " ")
            .trim();
        const greetingMessages = new Set([
            "barev", "barev dzez", "barev jan", "բարև", "բարեւ", "ողջույն",
            "բարի լույս", "բարի երեկո", "բարի օր", "hi", "hello", "hey",
            "good morning", "good afternoon", "good evening", "how are you",
            "how are you doing", "привет", "здравствуйте", "добрый день",
            "доброе утро", "как дела", "շնորհակալություն", "շնորհակալ եմ",
            "մերսի", "thanks", "thank you", "thank you very much", "спасибо",
            "inchpes es", "vonc es", "lav es", "inch ka"
        ]);
        if (greetingMessages.has(simpleGreeting)) return "chat";

        const websiteTopic = /\b(?:website|web\s*site|site|webpage|web\s*page|landing\s*page|online\s*store|web\s*app|portfolio|e-?commerce|shop|sayt|kayq|kayi|web\s*kayq|web\s*sayt|сайт|вебсайт|страниц(?:а|у|ы)?|лендинг|магазин|портфолио)\b/u.test(value)
            || /(կայք|վեբկայք|վեբ\s*կայք|կայքէջ|վեբէջ|ինտերնետային\s*էջ|լենդինգ|պորտֆոլիո|օնլայն\s*խանութ|сайт|вебсайт|страниц(?:а|у|ы)?|лендинг|магазин|портфолио)/u.test(value);
        const buildAction = /\b(?:create|build|make|generate|design|develop|code|construct|launch|start|need|want|looking\s+for|stexcir|stexcnel|stexcel|sarqir|sarqel|sarcir|sargir|patrastir|patrastel|generacru|uzum\s+em|petq\s+e|indz\s+petq)\b/u.test(value)
            || /(ստեղծիր|ստեղծել|ստեղծենք|կառուցիր|կառուցել|պատրաստիր|պատրաստել|սարքիր|սարքել|գեներացրու|ուզում\s+եմ|պետք\s+է|ինձ\s+պետք\s+է|ցանկանում\s+եմ)/u.test(value);
        const russianBuildAction = /(создай|создать|сделай|сделать|сгенерируй|разработай|построй|нужен|нужна|хочу|нужен\s+мне)/u.test(value);
        const needPhrase = /\b(?:i\s+need|i\s+want|we\s+need|we\s+want|looking\s+for)\b/u.test(value)
            || /(ուզում\s+եմ|եմ\s+ուզում|պետք\s+է|ինձ\s+պետք\s+է|uzum\s+em|em\s+uzum|petq\s+e|indz\s+petq)/u.test(value)
            || /(хочу|мне\s+нужен|мне\s+нужна|нам\s+нужен)/u.test(value);
        const negatedWebsiteIntent = /\b(?:don't|do not|not|never)\b.{0,55}\b(?:website|site|web\s*page)\b/u.test(value)
            || /(չեմ\s+ուզում.{0,45}(կայք|վեբ)|կայք.{0,25}(պետք\s+չէ|չեմ\s+ուզում)|մի\s+(?:ստեղծիր|կառուցիր).{0,30}կայք|не\s+(?:хочу|нужен|создавай).{0,45}(сайт|вебсайт))/u.test(value);
        const asksForInstructions = /^(?:how\s+(?:do\s+i|can\s+i|to)|tell\s+me\s+how|show\s+me\s+how|explain|teach\s+me|i\s+want\s+to\s+know|can\s+you\s+explain)\b/u.test(value)
            || /^(?:ինչպես\s+(?:կարող\s+եմ|ստեղծել|կառուցել)|ասա\s+ինչպես|բացատրիր|սովորեցրու|ուզում\s+եմ\s+իմանալ|ինչպես\s+անել)/u.test(value)
            || /^(?:как\s+(?:мне|создать|сделать)|расскажи\s+как|объясни|научи|хочу\s+узнать)/u.test(value);

        if (!negatedWebsiteIntent && !asksForInstructions && websiteTopic && (buildAction || russianBuildAction || needPhrase)) return "build";

        if (currentSite?.html) {
            const editAction = /\b(?:change|edit|modify|update|replace|add|remove|delete|fix|improve|redesign|make\s+it|move|resize|rewrite|shorten|expand|translate|poxir|poxel|avelacru|avelacnel|hanir|jnjir|lavacru)\b/u.test(value)
                || /(փոխիր|փոխել|փոփոխիր|ավելացրու|ավելացնել|հեռացրու|հանել|ջնջիր|կրճատիր|երկարացրու|մեծացրու|փոքրացրու|դարձրու|վերաձևավորիր|լավացրու|թարգմանիր)/u.test(value)
                || /(измени|изменить|добавь|добавить|убери|удали|замени|исправь|улучши|переделай|переведи)/u.test(value);
            const questionOnly = /^(?:what|why|how|what can|what do|do you|is it|does it)\b/u.test(value)
                || /^(?:ինչ|ինչու|ինչպես|հնարավո՞ր է|ինչ կարող ես|ինչպես կարող եմ|что|почему|как|что можешь|можно ли)/u.test(value);
            const negativeEdit = /^(?:don't|do not|never|մի\s|չ|не\s|не\s+надо)/u.test(value);
            if (editAction && !questionOnly && !negativeEdit) return "build";
        }

        return "chat";
    }

    function createAgentApprovalMessage(approval, requestBody, requestMode) {
        const article = document.createElement("article");
        article.className = "sp-ai-message sp-ai-message-assistant sp-ai-agent-approval";
        const avatar = document.createElement("span");
        avatar.className = "sp-ai-message-avatar";
        avatar.textContent = "K";
        const bubble = document.createElement("div");
        bubble.className = "sp-ai-message-bubble";
        const title = document.createElement("strong");
        title.textContent = t("agentApprovalTitle");
        const lead = document.createElement("p");
        lead.textContent = t("agentApprovalLead").replace("{project}", String(approval.project_id));
        bubble.append(title, lead);
        const details = document.createElement("details");
        const summary = document.createElement("summary");
        summary.textContent = t("agentApprovalDetails");
        const pre = document.createElement("pre");
        pre.textContent = JSON.stringify(approval.actions || [], null, 2);
        details.append(summary, pre);
        bubble.append(details);
        const controls = document.createElement("div");
        controls.className = "sp-ai-agent-approval-actions";
        const approve = document.createElement("button");
        approve.type = "button";
        approve.className = "sp-ai-agent-approve";
        approve.textContent = t("agentApprove");
        const reject = document.createElement("button");
        reject.type = "button";
        reject.className = "sp-ai-agent-reject";
        reject.textContent = t("agentReject");
        const status = document.createElement("span");
        status.className = "sp-ai-agent-approval-status";
        status.setAttribute("role", "status");
        controls.append(approve, reject, status);
        bubble.append(controls);
        article.append(avatar, bubble);
        messagesNode?.appendChild(article);
        if (messagesNode) messagesNode.scrollTop = messagesNode.scrollHeight;

        const decide = async (decision) => {
            if (approve.disabled || reject.disabled) return;
            let keepTaskActive = false;
            approve.disabled = true;
            reject.disabled = true;
            status.textContent = decision === "approve" ? t("agentApprovalRunning") : t("agentApprovalRejecting");
            isSending = true;
            if (sendButton) sendButton.disabled = true;
            const followupBody = {
                ...requestBody,
                approved_job_id: approval.job_id,
                approval_decision: decision,
                current_site: requestMode === "build" && currentSite.html && requestBody.task_mode !== "create" ? currentSite : requestBody.current_site,
            };
            activeAgentRequestController = new AbortController();
            try {
                const response = await fetch(assistantUrl, {
                    method: "POST",
                    credentials: "same-origin",
                    headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken, "Accept": "application/json" },
                    body: JSON.stringify(followupBody),
                    signal: activeAgentRequestController.signal,
                });
                const payload = await response.json().catch(() => ({}));
                if (!response.ok || !payload.success) throw new Error(payload.error || t("failed"));
                if (payload.mode === "approval_required") {
                    keepTaskActive = true;
                    status.textContent = t("agentApprovalNext");
                    createAgentApprovalMessage(payload.approval, followupBody, requestMode);
                    return;
                }
                if (payload.mode === "approval_rejected") {
                    status.textContent = t("agentApprovalRejected");
                    addMessage("assistant", payload.reply || t("agentApprovalRejected"));
                    return;
                }
                const reply = typeof payload.reply === "string" && payload.reply.trim() ? payload.reply.trim() : t("chatFailed");
                if (payload.mode !== "chat" && payload.site) {
                    const generatedSite = normalizeWebsiteFiles(payload.site);
                    if (!generatedSite) throw new Error(t("progressInvalidFiles"));
                    currentSite = generatedSite;
                    const normalized = normalizeDesign(payload.design);
                    design = normalized || design;
                    syncActionModeAvailability();
                    hasAiDesign = true;
                    syncVortexSubmitState();
                    renderBlueprint();
                    renderPreview();
                }
                status.textContent = t("agentApprovalCompleted");
                const operationSummary = (payload.operations || []).map((item) => `${item.tool}: ${item.status}`).join(" · ");
                conversation.push({ role: "assistant", content: reply });
                conversation = conversation.slice(-6);
                addMessage("assistant", operationSummary ? `${reply}\n\n${t("agentCompletedActions")}: ${operationSummary}` : reply);
            } catch (error) {
                if (error?.name === "AbortError") {
                    status.textContent = t("agentCancelled");
                } else {
                    status.textContent = error instanceof Error ? error.message : t("failed");
                    approve.disabled = false;
                    reject.disabled = false;
                }
            } finally {
                activeAgentRequestController = null;
                if (!keepTaskActive) clearActiveAgentTask(null, "");
                isSending = false;
                if (sendButton) sendButton.disabled = false;
            }
        };
        approve.addEventListener("click", () => decide("approve"));
        reject.addEventListener("click", () => decide("reject"));
    }

    async function sendChatMessage(message) {
        const text = String(message || "").trim();
        if (!text || isSending) return;
        if (text.length > 1800) {
            addMessage("assistant", t("failed"), "sp-ai-message-error");
            return;
        }

        const selectedTaskMode = actionModeSelect?.value || "auto";
        if (["edit", "css"].includes(selectedTaskMode) && !currentSite.html) {
            addMessage("assistant", t("actionNeedsSite"), "sp-ai-message-error");
            syncActionModeAvailability();
            return;
        }
        const requestMode = selectedTaskMode === "chat"
            ? "chat"
            : ["create", "edit", "css"].includes(selectedTaskMode)
                ? "build"
                : classifyBuilderIntent(text);
        if (requestMode === "build") {
            // A new build must finish successfully before the handoff can be sent.
            hasAiDesign = false;
            syncVortexSubmitState();
        }
        dismissInitialGuide();
        isSending = true;
        if (sendButton) sendButton.disabled = true;
        addMessage("user", text);
        conversation.push({ role: "user", content: text });
        conversation = conversation.slice(-6);
        const progress = requestMode === "build" ? createProgressMessage("build") : null;
        const chatTyping = requestMode === "chat" ? createChatTypingMessage() : null;
        let keepTaskActive = false;

        try {
            // Build-mode progress describes website work only. Ordinary chat
            // uses the small typing bubble above and never mentions website prep.
            progress?.setActive(0);
            const requestBody = {
                mode: requestMode,
                task_mode: selectedTaskMode,
                has_current_site: Boolean(currentSite.html),
                model: modelSelect?.value || root.dataset.defaultModel,
                language: langCode,
                messages: conversation,
                project_context: currentFormContext(),
                current_design: design,
                current_site: requestMode === "build" && selectedTaskMode !== "create" && currentSite.html ? currentSite : null,
                task_id: createAgentTaskId()
            };
            if (internalAgentSelect?.value && root.dataset.agentProjectId) {
                requestBody.agent_id = internalAgentSelect.value;
                requestBody.project_id = root.dataset.agentProjectId;
                requestBody.model = internalAgentSelect.selectedOptions?.[0]?.dataset.model || requestBody.model;
                requestBody.current_site = currentSite.html ? currentSite : null;
                activateAgentTask(requestBody.task_id, requestBody.agent_id, requestBody.project_id);
                activeAgentRequestController = new AbortController();
            }

            // Stage 2: send the request. Stage 3 remains active while the provider
            // works; the UI describes the Builder workflow, not hidden chain-of-thought.
            progress?.setActive(1);
            const requestPromise = fetch(assistantUrl, {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                    "X-CSRFToken": csrfToken,
                    "Accept": "application/json"
                },
                body: JSON.stringify(requestBody),
                ...(activeAgentRequestController ? { signal: activeAgentRequestController.signal } : {})
            });
            progress?.setActive(2);

            const response = await requestPromise;
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || !payload.success) {
                if (requestMode === "chat") {
                    chatTyping?.remove();
                    addMessage("assistant", payload.error || t("chatFailed"), "sp-ai-message-error");
                }
                else progress?.fail(payload.error || t("failed"));
                return;
            }

            if (payload.mode === "approval_required") {
                keepTaskActive = true;
                progress?.remove();
                chatTyping?.remove();
                const approvedSite = normalizeWebsiteFiles(payload.site);
                if (approvedSite) {
                    currentSite = approvedSite;
                    syncActionModeAvailability();
                    renderPreview();
                }
                createAgentApprovalMessage(payload.approval, requestBody, requestMode);
                return;
            }

            // Chat mode answers the message without creating, replacing or clearing
            // website files. Existing preview and design state remain untouched.
            if (payload.mode === "chat" || requestMode === "chat") {
                progress?.remove();
                chatTyping?.remove();
                const chatReply = typeof payload.reply === "string" && payload.reply.trim()
                    ? payload.reply.trim()
                    : t("chatFailed");
                conversation.push({ role: "assistant", content: chatReply });
                conversation = conversation.slice(-6);
                const operationSummary = (payload.operations || []).map((item) => `${item.tool}: ${item.status}`).join(" · ");
                addMessage("assistant", operationSummary ? `${chatReply}\n\n${t("agentCompletedActions")}: ${operationSummary}` : chatReply);
                return;
            }

            // Stage 4: the server has returned validated files; normalize them again
            // before they are placed in the browser preview.
            progress?.setActive(3);
            const normalized = normalizeDesign(payload.design);
            const generatedSite = normalizeWebsiteFiles(payload.site);
            if (!generatedSite) {
                progress?.fail(t("progressInvalidFiles"));
                return;
            }

            // Stage 5: apply those same HTML/CSS/JS files to the isolated preview.
            progress?.setActive(4);
            const reply = typeof payload.reply === "string" && payload.reply.trim()
                ? payload.reply.trim()
                : "The website preview has been updated.";
            design = normalized || design;
            currentSite = generatedSite;
            syncActionModeAvailability();
            hasAiDesign = true;
            syncVortexSubmitState();
            renderBlueprint();
            renderPreview();
            progress?.complete();

            conversation.push({ role: "assistant", content: reply });
            conversation = conversation.slice(-6);
            const operationSummary = (payload.operations || []).map((item) => `${item.tool}: ${item.status}`).join(" · ");
            addMessage("assistant", operationSummary ? `${reply}\n\n${t("agentCompletedActions")}: ${operationSummary}` : reply);
        } catch (error) {
            const messageText = error?.name === "AbortError"
                ? t("agentCancelled")
                : error instanceof Error && error.message ? error.message : t("failed");
            if (requestMode === "chat") chatTyping?.fail();
            else progress?.fail(messageText);
            if (error?.name === "AbortError") addMessage("assistant", messageText);
        } finally {
            activeAgentRequestController = null;
            if (!keepTaskActive) clearActiveAgentTask(null, "");
            isSending = false;
            if (sendButton) sendButton.disabled = false;
            chatInput?.focus({ preventScroll: true });
        }
    }

    chatForm?.addEventListener("submit", (event) => {
        event.preventDefault();
        const message = chatInput?.value || "";
        if (!message.trim() || isSending) return;
        // Empty the composer immediately; the next message can be typed while
        // the previous request is running (sending remains guarded).
        chatInput.value = "";
        chatInput.style.height = "";
        sendChatMessage(message);
    });

    // Enter sends immediately. Shift+Enter keeps textarea line breaks.
    // Ignore IME composition so Armenian/Russian input composition is safe.
    chatInput?.addEventListener("keydown", (event) => {
        if (event.key !== "Enter" || event.shiftKey || event.ctrlKey || event.altKey || event.metaKey) return;
        if (event.isComposing || event.keyCode === 229) return;
        event.preventDefault();
        if (!chatInput.value.trim() || isSending) return;
        if (typeof chatForm?.requestSubmit === "function") {
            chatForm.requestSubmit();
        } else {
            chatForm?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
        }
    });

    root.querySelectorAll("[data-sp-ai-prompt]").forEach((button) => {
        button.addEventListener("click", () => sendChatMessage(button.dataset.spAiPrompt || ""));
    });

    [controls.style, controls.layout, controls.font, controls.motion, controls.primary, controls.secondary].forEach((control) => {
        control?.addEventListener("change", updateFromControls);
        control?.addEventListener("input", updateFromControls);
    });

    // Keep the concept preview and design controls in sync when visitors edit
    // the original project wizard below the AI builder.
    function syncDesignFromProjectForm() {
        const readRadio = (name) => (
            projectForm.querySelector(`input[type="radio"][name="${name}"]:checked`)?.value
            || projectForm.querySelector(`input[type="hidden"][name="${name}"]`)?.value
            || ""
        );
        for (const name of ["website_type", "website_goal", "design_style", "layout_style", "font_style", "animation_level", "pages_scope"]) {
            const value = readRadio(name);
            if (validEnums[name].includes(value)) design[name] = value;
        }
        for (const name of ["required_pages", "features"]) {
            const selected = Array.from(projectForm.querySelectorAll(`input[type="checkbox"][name="${name}"]:checked, input[type="hidden"][name="${name}"]`)).map((input) => input.value);
            if (selected.length) design[name] = selected.filter((value) => validEnums[name].includes(value));
        }
        const primaryField = projectForm.elements.primary_color;
        const secondaryField = projectForm.elements.secondary_color;
        design.primary_color = validColor(primaryField?.value, design.primary_color);
        design.secondary_color = validColor(secondaryField?.value, design.secondary_color);
        renderBlueprint();
        renderPreview();
    }

    projectForm.addEventListener("change", syncDesignFromProjectForm);
    projectForm.elements.preferred_domain?.addEventListener("input", () => {
        if (previewUrl) previewUrl.textContent = projectForm.elements.preferred_domain.value.trim() || "your-domain.com";
    });


    function setSubmissionValue(name, value) {
        const field = projectForm.querySelector(`input[name="${CSS.escape(name)}"]`);
        if (field) field.value = String(value ?? "");
    }

    function setSubmissionList(name, values) {
        projectForm.querySelectorAll(`input[type="hidden"][name="${CSS.escape(name)}"]`).forEach((field) => field.remove());
        const container = document.getElementById("spAiHiddenProjectFields") || projectForm;
        (Array.isArray(values) ? values : []).forEach((value) => {
            const field = document.createElement("input");
            field.type = "hidden";
            field.name = name;
            field.value = String(value);
            container.appendChild(field);
        });
    }

    function createProjectDescription() {
        const userBrief = conversation
            .filter((item) => item.role === "user")
            .map((item) => item.content)
            .join("\n");
        const parts = [
            design.blueprint_summary,
            `Brand: ${design.brand_name}`,
            `Website: ${design.hero_title}`,
            design.hero_subtitle,
            userBrief ? `AI conversation brief:\n${userBrief}` : ""
        ].filter(Boolean);
        return parts.join("\n\n").slice(0, 3000);
    }

    function prepareVortexPayload() {
        setSubmissionValue("website_type", design.website_type);
        setSubmissionValue("website_goal", design.website_goal);
        setSubmissionValue("design_style", design.design_style);
        setSubmissionValue("pages_scope", design.pages_scope);
        setSubmissionValue("layout_style", design.layout_style);
        setSubmissionValue("font_style", design.font_style);
        setSubmissionValue("animation_level", design.animation_level);
        setSubmissionValue("primary_color", validColor(design.primary_color, "#5a9cff"));
        setSubmissionValue("secondary_color", validColor(design.secondary_color, "#a17bff"));
        setSubmissionValue("budget", "discuss");
        setSubmissionValue("deadline", "flexible");
        setSubmissionValue("target_audience", currentFormContext().target_audience || "");
        setSubmissionValue("description", createProjectDescription());
        setSubmissionList("required_pages", design.required_pages);
        setSubmissionList("features", design.features);
        if (blueprintPayload) blueprintPayload.value = JSON.stringify(design);
        if (websiteHtmlPayload) websiteHtmlPayload.value = currentSite.html;
        if (websiteCssPayload) websiteCssPayload.value = currentSite.css;
        if (websiteJsPayload) websiteJsPayload.value = currentSite.js;
    }

    function renderExternalAgentAccessNotice(emailSent) {
        if (!vortexStatus) return;
        document.getElementById("spExternalAgentAccessNotice")?.remove();

        const card = document.createElement("section");
        card.id = "spExternalAgentAccessNotice";
        card.className = "sp-agent-access-card";
        card.setAttribute("aria-live", "polite");

        const heading = document.createElement("h3");
        heading.textContent = t("agentAccessTitle");
        const message = document.createElement("p");
        message.textContent = emailSent ? t("agentClaimSent") : t("agentClaimFailed");
        card.append(heading, message);

        if (emailSent) {
            const link = document.createElement("a");
            link.className = "sp-agent-access-link";
            link.href = "/integrations";
            link.textContent = t("agentManage");
            card.appendChild(link);
        }

        vortexStatus.insertAdjacentElement("afterend", card);
    }

    projectForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (isSubmitting || submissionComplete) return;
        if (!canSubmitStartProject({ hasAiDesign, currentSite, conversation, isSubmitting, submissionComplete })) {
            if (vortexStatus) vortexStatus.textContent = t("vortexNeedDesign");
            return;
        }
        if (!projectForm.reportValidity()) return;

        if (!currentPreviewHtml) renderPreview();
        prepareVortexPayload();
        isSubmitting = true;
        syncVortexSubmitState();
        if (vortexButton) {
            const label = vortexButton.querySelector("[data-sp-ai-i18n='vortexSubmit']");
            if (label) label.textContent = t("vortexSending");
        }
        if (vortexStatus) vortexStatus.textContent = t("vortexSending");

        try {
            const response = await fetch(projectForm.action, {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Accept": "application/json",
                    "X-CSRFToken": csrfToken
                },
                body: new FormData(projectForm)
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || !payload.success) {
                throw new Error(payload.error || t("vortexFailure"));
            }
            const projectId = payload.project_id ? String(payload.project_id) : "—";
            const message = t("vortexSuccess").replace("{id}", projectId);
            if (vortexStatus) {
                vortexStatus.textContent = payload.package_ready ? message : `${message} ${t("vortexPackageWarning")}`;
            }
            if (payload.agent_access_enabled === true) {
                renderExternalAgentAccessNotice(payload.agent_claim_email_sent === true);
            }
            submissionComplete = true;
            syncVortexSubmitState();
            if (vortexButton) {
                const label = vortexButton.querySelector("[data-sp-ai-i18n='vortexSubmit']");
                if (label) label.textContent = t("vortexSubmit");
            }
        } catch (error) {
            if (vortexStatus) vortexStatus.textContent = error.message || t("vortexFailure");
            if (vortexButton) {
                const label = vortexButton.querySelector("[data-sp-ai-i18n='vortexSubmit']");
                if (label) label.textContent = t("vortexSubmit");
            }
        } finally {
            isSubmitting = false;
            syncVortexSubmitState();
        }
    });

    function initUploadImageLightbox() {
        if (!uploadList || document.getElementById("spAiImageLightbox")) return;

        const dialog = document.createElement("dialog");
        dialog.id = "spAiImageLightbox";
        dialog.className = "sp-ai-image-lightbox";
        dialog.setAttribute("aria-label", "Image preview");

        const toolbar = document.createElement("div");
        toolbar.className = "sp-ai-image-lightbox-toolbar";

        const title = document.createElement("span");
        title.className = "sp-ai-image-lightbox-title";
        title.textContent = "Image preview";

        const actions = document.createElement("div");
        actions.className = "sp-ai-image-lightbox-actions";

        const download = document.createElement("a");
        download.className = "sp-ai-image-lightbox-download";
        download.textContent = "↓ Download";
        download.setAttribute("download", "knowme-image");
        download.setAttribute("aria-label", "Download image");

        const close = document.createElement("button");
        close.className = "sp-ai-image-lightbox-close";
        close.type = "button";
        close.textContent = "×";
        close.setAttribute("aria-label", "Close image preview");

        actions.append(download, close);
        toolbar.append(title, actions);

        const stage = document.createElement("div");
        stage.className = "sp-ai-image-lightbox-stage";

        const preview = document.createElement("img");
        preview.className = "sp-ai-image-lightbox-image";
        preview.alt = "";
        preview.draggable = false;
        stage.appendChild(preview);
        dialog.append(toolbar, stage);
        document.body.appendChild(dialog);

        let activeTrigger = null;

        const openPreview = (thumbnail) => {
            // Generated concepts keep their original JPEG data URL for the large
            // preview; the small list thumbnail remains the optimized WebP file.
            const source = thumbnail.dataset.spAiFullSizeSrc || thumbnail.currentSrc || thumbnail.src;
            if (!source || !/^(?:data:image\/(?:png|jpe?g|webp|gif|avif);base64,|https?:\/\/)/i.test(source)) return;

            activeTrigger = thumbnail;
            preview.src = source;
            preview.alt = thumbnail.alt || "Generated image";
            title.textContent = thumbnail.dataset.spAiFileName || "Image preview";
            download.href = source;
            let fileName = (thumbnail.dataset.spAiFileName || "knowme-image")
                .replace(/[\\/:*?"<>|]+/g, "-")
                .slice(0, 120);
            if (thumbnail.dataset.spAiFullSizeSrc && source.startsWith("data:image/jpeg")) {
                fileName = fileName.replace(/\.(?:png|jpe?g|webp|gif|avif)$/i, "") + ".jpg";
            }
            download.download = fileName || "knowme-image";

            if (typeof dialog.showModal === "function") {
                if (!dialog.open) dialog.showModal();
            } else {
                dialog.setAttribute("open", "");
            }
            close.focus({ preventScroll: true });
        };

        const closePreview = () => {
            if (dialog.open && typeof dialog.close === "function") dialog.close();
            else dialog.removeAttribute("open");
        };

        close.addEventListener("click", closePreview);
        dialog.addEventListener("click", (event) => {
            // Clicking the dimmed dialog surface or empty image stage closes it.
            if (event.target === dialog || event.target === stage) closePreview();
        });
        dialog.addEventListener("close", () => {
            preview.removeAttribute("src");
            download.removeAttribute("href");
            activeTrigger?.focus?.({ preventScroll: true });
            activeTrigger = null;
        });

        // Event delegation is intentional: updateUploadPreview() rebuilds this list
        // whenever files are added, removed, or generated by the concept-image action.
        uploadList.addEventListener("click", (event) => {
            const target = event.target;
            const thumbnail = target instanceof Element
                ? target.closest('.sp-ai-upload-item img[data-sp-ai-image-preview="true"]')
                : null;
            if (thumbnail && uploadList.contains(thumbnail)) openPreview(thumbnail);
        });

        uploadList.addEventListener("keydown", (event) => {
            if (event.key !== "Enter" && event.key !== " ") return;
            const target = event.target;
            const thumbnail = target instanceof Element
                ? target.closest('.sp-ai-upload-item img[data-sp-ai-image-preview="true"]')
                : null;
            if (!thumbnail || !uploadList.contains(thumbnail)) return;
            event.preventDefault();
            openPreview(thumbnail);
        });
    }

    initUploadImageLightbox();

    function updateUploadPreview() {
        if (!uploadInput || !uploadList) return;
        uploadList.replaceChildren();
        const files = Array.from(uploadInput.files || []);
        files.forEach((file, index) => {
            const item = document.createElement("div");
            item.className = "sp-ai-upload-item";
            const image = document.createElement("img");
            image.alt = file.name;
            image.loading = "lazy";
            image.decoding = "async";
            image.tabIndex = 0;
            image.setAttribute("role", "button");
            image.setAttribute("aria-label", `${file.name}: open larger image preview`);
            image.dataset.spAiImagePreview = "true";
            image.dataset.spAiFileName = file.name;
            if (file.name.startsWith("knowme-ai-hero-") && generatedImageDataUrl.startsWith("data:image/")) {
                image.dataset.spAiFullSizeSrc = generatedImageDataUrl;
            }
            const label = document.createElement("span");
            label.textContent = `${file.name} · ${(file.size / 1024).toFixed(0)} KB`;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = "×";
            remove.setAttribute("aria-label", `${t("removed")}: ${file.name}`);
            remove.addEventListener("click", () => {
                const removedFile = files[index];
                const transfer = new DataTransfer();
                files.forEach((candidate, candidateIndex) => {
                    if (candidateIndex !== index) transfer.items.add(candidate);
                });
                uploadInput.files = transfer.files;
                if (removedFile?.name?.startsWith("knowme-ai-hero-")) {
                    generatedImageDataUrl = "";
                }
                updateUploadPreview();
            });
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === "string") {
                    image.src = reader.result;
                }
            };
            reader.readAsDataURL(file);
            item.append(image, label, remove);
            uploadList.appendChild(item);
        });
    }

    async function generatedDataUrlToWebpFile(dataUrl) {
        const image = new Image();
        image.decoding = "async";
        await new Promise((resolve, reject) => {
            image.onload = resolve;
            image.onerror = () => reject(new Error(t("imageFailed")));
            image.src = dataUrl;
        });
        const longestSide = Math.max(image.naturalWidth, image.naturalHeight);
        if (!longestSide) throw new Error(t("imageFailed"));
        const scale = Math.min(1, 1400 / longestSide);
        const canvas = document.createElement("canvas");
        canvas.width = Math.max(1, Math.round(image.naturalWidth * scale));
        canvas.height = Math.max(1, Math.round(image.naturalHeight * scale));
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error(t("imageFailed"));
        context.drawImage(image, 0, 0, canvas.width, canvas.height);
        const blob = await new Promise((resolve) => canvas.toBlob(resolve, "image/webp", 0.80));
        if (!blob || blob.size > 2 * 1024 * 1024) throw new Error(t("imageAttachFailed"));
        return new File([blob], `knowme-ai-hero-${Date.now()}.webp`, {
            type: "image/webp",
            lastModified: Date.now()
        });
    }

    async function attachGeneratedImageToProject(dataUrl) {
        if (!uploadInput) return false;
        const currentFiles = Array.from(uploadInput.files || []);
        const referenceFiles = currentFiles.filter((file) => !file.name.startsWith("knowme-ai-hero-"));
        if (referenceFiles.length >= 4) return false;
        const generatedFile = await generatedDataUrlToWebpFile(dataUrl);
        const combinedBytes = referenceFiles.reduce((sum, file) => sum + file.size, 0) + generatedFile.size;
        if (combinedBytes > 8 * 1024 * 1024) return false;
        const transfer = new DataTransfer();
        referenceFiles.forEach((file) => transfer.items.add(file));
        transfer.items.add(generatedFile);
        uploadInput.files = transfer.files;
        updateUploadPreview();
        return true;
    }

    uploadInput?.addEventListener("change", () => {
        const files = Array.from(uploadInput.files || []);
        const total = files.reduce((sum, file) => sum + file.size, 0);
        const valid = files.length <= 4
            && total <= 8 * 1024 * 1024
            && files.every((file) => ["image/png", "image/jpeg", "image/webp"].includes(file.type) && file.size <= 2 * 1024 * 1024);
        if (!valid) {
            uploadInput.value = "";
            uploadList?.replaceChildren();
            if (imageStatus) imageStatus.textContent = t("uploadError");
            return;
        }
        if (imageStatus) imageStatus.textContent = files.length ? `${files.length} ${t("uploadCount")}` : "";
        updateUploadPreview();
    });

    generateImageButton?.addEventListener("click", async () => {
        if (!imageUrl || generateImageButton.disabled) return;
        generateImageButton.disabled = true;
        if (imageStatus) imageStatus.textContent = t("imageWorking");
        try {
            const response = await fetch(imageUrl, {
                method: "POST",
                credentials: "same-origin",
                headers: { "Content-Type": "application/json", "X-CSRFToken": csrfToken, "Accept": "application/json" },
                body: JSON.stringify({ prompt: design.visual_prompt || `${design.design_style} website hero image for ${design.website_type}` })
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || !payload.success || typeof payload.image_data_url !== "string" || !payload.image_data_url.startsWith("data:image/jpeg;base64,")) {
                throw new Error(payload.error || t("imageFailed"));
            }
            generatedImageDataUrl = payload.image_data_url;
            let attached = false;
            try {
                attached = await attachGeneratedImageToProject(generatedImageDataUrl);
            } catch {
                attached = false;
            }
            if (imageStatus) imageStatus.textContent = attached ? t("imageReady") : t("imageAttachFailed");
        } catch (error) {
            if (imageStatus) imageStatus.textContent = error.message || t("imageFailed");
        } finally {
            generateImageButton.disabled = false;
        }
    });

    // Button particles render only after a visitor clicks; there is no idle WebGL loop.
    initBuilderButtonThreeFx();

    // Initial concept, respecting any fields restored after a server-side form error.
    syncVortexSubmitState();
    syncDesignFromProjectForm();
    renderBlueprint();
    renderPreview();
})();

/* Sketchfab discovery and project selection. Import/download happens only after
   the project owner verifies their email and authorizes their own Sketchfab account. */
(() => {
    "use strict";
    const root = document.getElementById("spSketchfabPicker");
    if (!root) return;
    const searchInput = document.getElementById("spSketchfabSearch");
    const searchButton = document.getElementById("spSketchfabSearchButton");
    const status = document.getElementById("spSketchfabSearchStatus");
    const results = document.getElementById("spSketchfabResults");
    const selectedRoot = document.getElementById("spSketchfabSelected");
    const hidden = document.getElementById("spSketchfabSelection");
    if (!searchInput || !searchButton || !status || !results || !selectedRoot || !hidden) return;

    const selected = new Map();
    const searchUrl = root.dataset.searchUrl || "/api/sketchfab/models";
    const allowedUid = /^[a-f0-9]{32}$/;
    const allowedHost = (value) => {
        try {
            const url = new URL(value);
            return url.protocol === "https:" && ["sketchfab.com", "www.sketchfab.com"].includes(url.hostname);
        } catch { return false; }
    };

    const copy = {
        en: {
            noSelection: "No Sketchfab models selected yet.", selectedHeading: (n, max) => `Selected Sketchfab models (${n}/${max})`, remove: "Remove",
            by: "by", creatorFallback: "Sketchfab creator", downloadable: "Downloadable", view: "View on Sketchfab ↗",
            selected: "Selected", choose: "Choose model", max: "You can select a maximum of 12 3D models across KNOWME and Sketchfab.",
            added: (name) => `${name} added to your project brief. Import it after verifying your project email and connecting Sketchfab.`,
            query: "Enter a model name or paste a Sketchfab model link.", searching: "Searching Sketchfab…",
            unavailable: "Sketchfab search is unavailable.", noResults: "No downloadable CC0 / CC Attribution models matched. Try another search or open Sketchfab.",
            count: (n) => `${n} eligible models found. Choose the models that fit your design.`, failed: "Sketchfab search failed. Try again."
        },
        hy: {
            noSelection: "Sketchfab-ի մոդելներ դեռ ընտրված չեն։", selectedHeading: (n, max) => `Ընտրված Sketchfab մոդելներ (${n}/${max})`, remove: "Հեռացնել",
            by: "հեղինակ՝", creatorFallback: "Sketchfab-ի հեղինակ", downloadable: "Ներբեռնվող է", view: "Դիտել Sketchfab-ում ↗",
            selected: "Ընտրված է", choose: "Ընտրել մոդելը", max: "KNOWME-ի և Sketchfab-ի գրադարաններից կարող ես ընտրել առավելագույնը 12 3D մոդել։",
            added: (name) => `${name} մոդելն ավելացվել է նախագծի նկարագրությանը։ Ներմուծումը հասանելի կլինի նախագծի էլ․ փոստը հաստատելուց և Sketchfab-ը միացնելուց հետո։`,
            query: "Մուտքագրիր մոդելի անունը կամ տեղադրիր Sketchfab մոդելի հղումը։", searching: "Որոնում Sketchfab-ում…",
            unavailable: "Sketchfab-ի որոնումն այժմ հասանելի չէ։", noResults: "Համապատասխան ներբեռնվող CC0 / CC Attribution մոդելներ չգտնվեցին։ Փորձիր այլ որոնում կամ բացիր Sketchfab-ը։",
            count: (n) => `Գտնվել է ${n} համապատասխան մոդել։ Ընտրիր քո դիզայնին համապատասխանները։`, failed: "Sketchfab-ի որոնումը ձախողվեց։ Փորձիր կրկին։"
        },
        ru: {
            noSelection: "Модели Sketchfab ещё не выбраны.", selectedHeading: (n, max) => `Выбранные модели Sketchfab (${n}/${max})`, remove: "Удалить",
            by: "автор:", creatorFallback: "Автор Sketchfab", downloadable: "Доступно для скачивания", view: "Открыть на Sketchfab ↗",
            selected: "Выбрано", choose: "Выбрать модель", max: "В библиотеках KNOWME и Sketchfab можно выбрать не более 12 3D-моделей.",
            added: (name) => `Модель «${name}» добавлена в описание проекта. Импорт станет доступен после подтверждения электронной почты проекта и подключения Sketchfab.`,
            query: "Введите название модели или вставьте ссылку на модель Sketchfab.", searching: "Поиск на Sketchfab…",
            unavailable: "Поиск Sketchfab сейчас недоступен.", noResults: "Подходящих скачиваемых моделей CC0 / CC Attribution не найдено. Попробуйте другой запрос или откройте Sketchfab.",
            count: (n) => `Найдено подходящих моделей: ${n}. Выберите модели для вашего дизайна.`, failed: "Не удалось выполнить поиск Sketchfab. Попробуйте ещё раз."
        }
    };

    const language = () => {
        const value = (document.documentElement.lang || "en").toLowerCase();
        if (value.startsWith("hy") || value === "am") return "hy";
        if (value.startsWith("ru")) return "ru";
        return "en";
    };
    const tr = (key, ...args) => {
        const value = copy[language()][key] ?? copy.en[key];
        return typeof value === "function" ? value(...args) : (value || key);
    };

    let lastModels = [];
    let statusState = null;
    function setStatus(key, ...args) {
        statusState = { key, args };
        status.textContent = copy[language()][key] ? tr(key, ...args) : key;
    }
    function setStatusText(value) {
        statusState = { text: String(value || tr("failed")) };
        status.textContent = statusState.text;
    }

    function syncSelected() {
        hidden.value = JSON.stringify(Array.from(selected.values()).map((item) => ({ uid: item.uid })));
        selectedRoot.replaceChildren();
        if (!selected.size) {
            const note = document.createElement("p");
            note.className = "kn-sketchfab-empty-selection";
            note.textContent = tr("noSelection");
            selectedRoot.appendChild(note);
            return;
        }
        const heading = document.createElement("strong");
        heading.className = "kn-sketchfab-selected-title";
        heading.textContent = tr("selectedHeading", selected.size, 12);
        selectedRoot.appendChild(heading);
        for (const item of selected.values()) {
            const chip = document.createElement("div");
            chip.className = "kn-sketchfab-selected-chip";
            chip.dataset.sketchfabUid = item.uid;
            const name = document.createElement("span");
            name.textContent = item.title;
            const remove = document.createElement("button");
            remove.type = "button";
            remove.textContent = tr("remove");
            remove.setAttribute("aria-label", `${tr("remove")} ${item.title}`);
            remove.addEventListener("click", () => { selected.delete(item.uid); syncSelected(); });
            chip.append(name, remove);
            selectedRoot.appendChild(chip);
        }
    }

    function buildCard(item) {
        const card = document.createElement("article");
        card.className = "kn-sketchfab-result-card";
        if (item.thumbnail_url && allowedHost(item.thumbnail_url)) {
            const image = document.createElement("img");
            image.loading = "lazy";
            image.decoding = "async";
            image.alt = "";
            image.src = item.thumbnail_url;
            card.appendChild(image);
        }
        const content = document.createElement("div");
        content.className = "kn-sketchfab-result-copy";
        const title = document.createElement("strong");
        title.textContent = item.title;
        const creator = document.createElement("span");
        creator.textContent = `${tr("by")} ${item.author || tr("creatorFallback")}`;
        const license = document.createElement("small");
        license.textContent = `${item.license} · ${tr("downloadable")}`;
        content.append(title, creator, license);
        const actions = document.createElement("div");
        actions.className = "kn-sketchfab-result-actions";
        if (allowedHost(item.source_url)) {
            const view = document.createElement("a");
            view.href = item.source_url;
            view.target = "_blank";
            view.rel = "noopener noreferrer";
            view.textContent = tr("view");
            actions.appendChild(view);
        }
        const add = document.createElement("button");
        add.type = "button";
        add.textContent = selected.has(item.uid) ? tr("selected") : tr("choose");
        add.disabled = selected.has(item.uid);
        add.addEventListener("click", () => {
            if (selected.size >= 12) {
                setStatus("max");
                return;
            }
            selected.set(item.uid, { uid: item.uid, title: item.title });
            add.disabled = true;
            add.textContent = tr("selected");
            syncSelected();
            setStatus("added", item.title);
        });
        actions.appendChild(add);
        content.appendChild(actions);
        card.appendChild(content);
        return card;
    }

    function renderResults() {
        results.replaceChildren();
        const fragment = document.createDocumentFragment();
        lastModels.forEach((item) => fragment.appendChild(buildCard(item)));
        results.appendChild(fragment);
    }

    function refreshLanguage() {
        if (statusState?.key) setStatus(statusState.key, ...(statusState.args || []));
        else if (statusState?.text) setStatusText(statusState.text);
        syncSelected();
        renderResults();
    }

    async function runSearch() {
        const query = (searchInput.value || "").trim();
        if (query.length < 2) {
            setStatus("query");
            searchInput.focus();
            return;
        }
        searchButton.disabled = true;
        searchButton.setAttribute("aria-busy", "true");
        setStatus("searching");
        lastModels = [];
        results.replaceChildren();
        try {
            const url = new URL(searchUrl, window.location.origin);
            url.searchParams.set("q", query);
            const response = await fetch(url.toString(), {
                method: "GET", credentials: "same-origin", cache: "no-store",
                headers: { "Accept": "application/json" }
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok) throw new Error(payload.error || tr("unavailable"));
            const models = Array.isArray(payload.results) ? payload.results : [];
            lastModels = models.filter((item) => item && allowedUid.test(String(item.uid || "")) && item.downloadable === true);
            if (!lastModels.length) {
                setStatus("noResults");
                return;
            }
            renderResults();
            setStatus("count", results.children.length);
        } catch (error) {
            setStatusText(error?.message || tr("failed"));
        } finally {
            searchButton.disabled = false;
            searchButton.removeAttribute("aria-busy");
        }
    }

    searchButton.addEventListener("click", runSearch);
    searchInput.addEventListener("keydown", (event) => {
        if (event.key === "Enter") { event.preventDefault(); runSearch(); }
    });
    if ("MutationObserver" in window) {
        new MutationObserver(refreshLanguage).observe(document.documentElement, {
            attributes: true, attributeFilter: ["lang"]
        });
    }
    document.addEventListener("knowme:languagechange", refreshLanguage);
    syncSelected();
})();
