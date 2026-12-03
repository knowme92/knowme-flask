/* KNOWME Studio Start Project bundle.
 * Includes the Three.js scene, route text interaction and safe AI Website Builder.
 * Consolidated from start_project_3d.js + start_project_ai_builder.js.
 */
import * as THREE from "./vendor/three.module.js";
import { RoomEnvironment } from "./vendor/RoomEnvironment.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";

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
        } catch (error) {
            canvas.hidden = true;
            preview.classList.add("sp-preview-3d-css-fallback");
            return;
        }

        const width = Math.max(120, canvas.clientWidth || 180);
        const height = Math.max(54, canvas.clientHeight || 78);
        accentRenderer.setPixelRatio(
            Math.min(window.devicePixelRatio || 1, veryLowPower ? 0.72 : (lowPower ? 0.92 : 1.3))
        );
        accentRenderer.setSize(width, height, false);
        accentRenderer.setClearColor(0x000000, 0);
        accentRenderer.outputColorSpace = THREE.SRGBColorSpace;
        accentRenderer.toneMapping = THREE.ACESFilmicToneMapping;
        accentRenderer.toneMappingExposure = 1.08;

        const accentScene = new THREE.Scene();
        const accentCamera = new THREE.PerspectiveCamera(34, width / height, 0.1, 20);
        accentCamera.position.set(0, 0, 4.2);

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
        const core = new THREE.Mesh(new THREE.IcosahedronGeometry(0.52, 2), coreMaterial);
        core.name = "KNOWME_LivePreview_Core";
        system.add(core);

        const wire = new THREE.Mesh(
            new THREE.IcosahedronGeometry(0.535, 1),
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
            new THREE.TorusGeometry(0.9, 0.008, 5, lowPower ? 64 : 112),
            new THREE.MeshBasicMaterial({ color: 0x69c8ff, transparent: true, opacity: 0.6, depthWrite: false })
        );
        orbitA.rotation.set(1.12, 0.18, -0.42);
        system.add(orbitA);

        const orbitB = new THREE.Mesh(
            new THREE.TorusGeometry(0.76, 0.006, 5, lowPower ? 56 : 96),
            new THREE.MeshBasicMaterial({ color: 0xff7484, transparent: true, opacity: 0.43, depthWrite: false })
        );
        orbitB.rotation.set(0.48, 1.05, 0.58);
        system.add(orbitB);

        const orbitC = new THREE.Mesh(
            new THREE.TorusGeometry(1.02, 0.0035, 4, lowPower ? 64 : 112),
            new THREE.MeshBasicMaterial({ color: 0xf4f8ff, transparent: true, opacity: 0.23, depthWrite: false })
        );
        orbitC.rotation.set(0.82, 0.42, 0.94);
        system.add(orbitC);

        const satellite = new THREE.Mesh(
            new THREE.SphereGeometry(0.075, lowPower ? 10 : 16, lowPower ? 8 : 12),
            new THREE.MeshStandardMaterial({ color: 0xf0f8ff, emissive: 0x65baff, emissiveIntensity: 0.7, roughness: 0.26 })
        );
        const satellitePivot = new THREE.Group();
        satellite.position.set(0.9, 0, 0);
        satellitePivot.add(satellite);
        satellitePivot.rotation.set(1.12, 0.18, -0.42);
        system.add(satellitePivot);

        let frameId = 0;
        let lastFrameTime = 0;
        let visible = !document.hidden;
        let disposed = false;

        const draw = (time) => {
            frameId = 0;
            if (disposed || !visible || document.hidden) return;
            // Use native RAF/vsync instead of an artificial 28 FPS cap.
            const delta = lastFrameTime ? Math.min((time - lastFrameTime) / 1000, 0.04) : 1 / 60;
            lastFrameTime = time;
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
            accentRenderer.render(accentScene, accentCamera);
            frameId = window.requestAnimationFrame(draw);
        };

        const start = () => {
            if (!frameId && visible && !disposed) frameId = window.requestAnimationFrame(draw);
        };
        const stop = () => {
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = 0;
            lastFrameTime = 0;
        };

        const resizeObserver = "ResizeObserver" in window
            ? new ResizeObserver(() => {
                const nextWidth = Math.max(120, canvas.clientWidth || 180);
                const nextHeight = Math.max(54, canvas.clientHeight || 78);
                accentCamera.aspect = nextWidth / nextHeight;
                accentCamera.updateProjectionMatrix();
                accentRenderer.setSize(nextWidth, nextHeight, false);
            })
            : null;
        resizeObserver?.observe(canvas);

        document.addEventListener("visibilitychange", () => {
            visible = !document.hidden;
            if (visible) start();
            else stop();
        });
        window.addEventListener("pagehide", () => {
            disposed = true;
            stop();
            resizeObserver?.disconnect();
            [core.geometry, wire.geometry, orbitA.geometry, orbitB.geometry, orbitC.geometry, satellite.geometry].forEach((geometry) => geometry.dispose());
            [coreMaterial, wire.material, orbitA.material, orbitB.material, orbitC.material, satellite.material].forEach((material) => material.dispose());
            accentRenderer.dispose();
        }, { once: true });
        start();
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
        } catch (error) {
            panel.dataset.spChatThree = "fallback";
            return;
        }

        const pixelRatio = Math.min(window.devicePixelRatio || 1, lowPower ? 0.62 : 0.9);
        chatRenderer.setPixelRatio(pixelRatio);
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
        const particleGeometry = new THREE.SphereGeometry(0.045, lowPower ? 7 : 9, lowPower ? 6 : 8);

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
            const samples = lowPower ? 34 : 52;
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
            const segments = lowPower ? 42 : 64;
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
            particles.push({ curve, node, speed, phase: phase / (Math.PI * 2) });
            return curve;
        }

        function rebuildField() {
            const width = Math.max(1, panel.clientWidth);
            const height = Math.max(1, panel.clientHeight);
            const aspect = width / height;
            const halfHeight = 4.2;
            chatCamera.left = -halfHeight * aspect;
            chatCamera.right = halfHeight * aspect;
            chatCamera.top = halfHeight;
            chatCamera.bottom = -halfHeight;
            chatCamera.updateProjectionMatrix();
            chatRenderer.setSize(width, height, false);

            clearField();
            createWave(3.48, 0.35, 0xff4058, 0xffe8ed, 0.035, 0.92);
            createWave(-3.48, 2.15, 0x329cff, 0xf2f8ff, 0.027, 0.94);
            createWave(0.15, 4.0, 0xdceeff, 0xff5870, 0.018, 0.23);
            renderChatFrame(0, true);
        }

        let frameId = 0;
        let lastFrame = 0;
        let pageVisible = !document.hidden;
        let panelVisible = true;
        let disposed = false;

        function renderChatFrame(time = 0, staticFrame = false) {
            if (disposed) return;
            const seconds = time * 0.001;
            if (!staticFrame && !reducedMotion) {
                neonField.rotation.z = Math.sin(seconds * 0.19) * 0.012;
                neonField.rotation.y = Math.sin(seconds * 0.23) * 0.025;
                neonField.position.y = Math.sin(seconds * 0.32) * 0.035;
            }
            particles.forEach((particle) => {
                const u = staticFrame || reducedMotion
                    ? ((particle.phase + 1) % 1)
                    : ((seconds * particle.speed + particle.phase + 1) % 1);
                particle.node.position.copy(particle.curve.getPointAt(u));
                const pulse = (!staticFrame && !reducedMotion)
                    ? 0.72 + Math.sin(seconds * 2.0 + particle.phase * 6) * 0.22
                    : 0.86;
                particle.node.scale.setScalar(pulse);
            });
            chatRenderer.render(chatScene, chatCamera);
        }

        function stop() {
            if (frameId) window.cancelAnimationFrame(frameId);
            frameId = 0;
            lastFrame = 0;
        }

        function draw(time) {
            frameId = 0;
            if (disposed || !pageVisible || !panelVisible || document.hidden) return;
            // Low-power tier keeps the scene subtle while retaining true Three.js.
            const minFrameGap = lowPower ? 40 : 0;
            if (!lastFrame || time - lastFrame >= minFrameGap) {
                renderChatFrame(time, false);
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
            ? new ResizeObserver(rebuildField)
            : null;
        resizeObserver?.observe(panel);
        if (!resizeObserver) window.addEventListener("resize", rebuildField, { passive: true });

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
            if (!resizeObserver) window.removeEventListener("resize", rebuildField);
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
    let lastFrameTime = 0;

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

    function addStarField() {
        const count = lowPower ? 260 : 620;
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
            size: lowPower ? 0.055 : 0.065,
            vertexColors: true,
            transparent: true,
            opacity: 0.64,
            sizeAttenuation: true,
            depthWrite: false
        });

        starField = new THREE.Points(geometry, material);
        starField.name = "KNOWME_Background_Stars";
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

    const orbitTracks = [];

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

        tracks.forEach((config, index) => {
            const orbit = new THREE.Group();
            orbit.name = `KNOWME_Orbital_Track_${index + 1}`;
            orbit.rotation.set(config.tiltX, config.tiltY, config.tiltZ);

            const ringGeometry = new THREE.TorusGeometry(
                config.radius, 0.009, lowPower ? 4 : 6, lowPower ? 88 : 220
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
                new THREE.SphereGeometry(config.planetSize, lowPower ? 12 : 22, lowPower ? 10 : 16),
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
                ringMaterial,
                planetMaterial,
                auraMaterial,
                planet,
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
        } catch (error) {
            console.warn("[KNOWME Builder] WebGL renderer unavailable:", error?.name || "Error");
            setStatus("heroFallback", "3D PREVIEW NOT AVAILABLE · STATIC FALLBACK", true);
            setModelLoaderState("error");
            hero.classList.add("sp3d-fallback");
            return;
        }

        renderer.setPixelRatio(
            Math.min(window.devicePixelRatio || 1, veryLowPower ? 0.78 : (lowPower ? 0.92 : 1.3))
        );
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

        const updateCameraPosition = (smooth = true) => {
            const damping = smooth ? 0.16 : 1;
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

        if (!lowPower) {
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
            renderer.setSize(width, height, false);
            camera.aspect = width / height;
            camera.updateProjectionMatrix();
            updateCameraPosition(false);
            renderer.render(scene, camera);
        };

        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(hero);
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
            try { hero.setPointerCapture(event.pointerId); } catch (_) { /* optional */ }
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

        const visibilityObserver = new IntersectionObserver((entries) => {
            visible = entries.some((entry) => entry.isIntersecting);
            if (visible && !reducedMotion && !document.hidden && !frame) animate();
        }, { threshold: 0.01 });
        visibilityObserver.observe(hero);

        document.addEventListener("visibilitychange", () => {
            if (document.hidden) {
                if (frame) cancelAnimationFrame(frame);
                frame = 0;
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

        if (!reducedMotion) animate();
        else renderer.render(scene, camera);

        function animate() {
            if (frame || !renderer || !visible || document.hidden) return;
            const tick = (now) => {
                frame = 0;
                if (!visible || document.hidden) return;

                const delta = lastFrameTime ? Math.min((now - lastFrameTime) / 1000, 0.05) : 0;
                lastFrameTime = now;

                const time = now * 0.001;

                // Ease the hover offset so the galaxy responds like a camera with mass.
                pointerParallaxX += (targetPointerParallaxX - pointerParallaxX) * 0.035;
                pointerParallaxY += (targetPointerParallaxY - pointerParallaxY) * 0.035;

                if (spaceRoot) spaceRoot.position.y = Math.sin(time * 0.28) * 0.035;
                if (galaxyPivot) galaxyPivot.rotation.y = time * 0.026;
                if (blackHolePivot) blackHolePivot.rotation.y = -time * 0.009;
                if (blackHoleMixer) blackHoleMixer.update(delta);
                redLight.intensity = 8.1 + Math.sin(time * 0.34) * 0.36;
                blueLight.intensity = 9.9 + Math.cos(time * 0.29 + 0.8) * 0.48;

                orbitTracks.forEach((track, index) => {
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
                });
                if (starField) starField.rotation.y = time * 0.004;

                updateCameraPosition(true);

                renderer.render(scene, camera);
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
    const messagesNode = document.getElementById("spAiMessages");
    const chatForm = document.getElementById("spAiChatForm");
    const chatInput = document.getElementById("spAiChatInput");
    const sendButton = document.getElementById("spAiSendButton");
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

    [modelSelect, controls.style, controls.layout, controls.font, controls.motion].forEach(enhanceSelect);

    const copy = {
        en: {
            vortexKicker: "PROJECT DELIVERY", vortexTitle: "Send your finished website to KNOWME Studio", vortexHelp: "The AI design, website preview and project blueprint will be packed into an editable starter ZIP for the KNOWME team.", contactName: "Your name *", contactEmail: "Email address *", contactPhone: "Phone / Telegram (optional)", contactCompany: "Company / brand (optional)", contactDomain: "Preferred domain (optional)", contactConsent: "I agree that KNOWME Studio may review this project and contact me about it.", vortexSubmit: "Send", vortexSending: "Preparing and sending…", vortexNeedDesign: "First describe your website in the AI chat and wait for the design preview to update.", vortexSuccess: "Project #{id} was sent to KNOWME Studio. The editable starter ZIP is ready in the Admin Dashboard.", vortexPackageWarning: "The project was received, but the ZIP could not be created. Check the server log.", vortexFailure: "The project could not be sent. Check the required fields and try again.",
            builderTitle: "Build your website with AI",
            builderIntro: "Describe your idea. Shape the design together. See the website preview update as your blueprint evolves.",
            ready: "READY", thinking: "KNOWME AI is thinking…", failed: "The request could not be completed. Please try again.",
            imageWorking: "Generating a concept image…", imageReady: "Concept image generated and added to your project attachments.", imageAttachFailed: "The image is previewed, but could not be attached. Upload it separately or remove another reference image.",
            imageFailed: "Image generation is unavailable right now.", previewKicker: "LIVE WEBSITE", previewTitle: "Your website takes shape", live: "LIVE PREVIEW",
            previewNote: "Interactive concept preview · not a published website", blueprintPending: "Waiting for your first design", blueprintReady: "Blueprint updated",
            structureEmpty: "Your page structure and content plan will appear here after the first AI design response.", applied: "Blueprint applied to the project brief.",
            uploadError: "Use up to 4 PNG, JPG or WEBP images, 2 MB each (8 MB total).", uploading: "Checking image references…", removed: "Remove image",
            send: "Send", modelLabel: "AI DESIGN ENGINE", modelNote: "Available models · availability and limits may vary", chatTitle: "KNOWME AI", chatSubtitle: "Your design partner",
            welcome: "Tell me about your business, audience and the feeling you want your website to create. I’ll turn your brief into a design blueprint and a live concept.",
            suggestBusiness: "Business website", suggestPortfolio: "Creative portfolio", suggestFuturistic: "Futuristic landing page", inputLabel: "Describe your website idea", inputPlaceholder: "Describe the website you want to create…",
            composerHint: "AI creates a blueprint, not executable code.", privacyNote: "Do not enter passwords, payment details or confidential information.",
            blueprintKicker: "PROJECT BLUEPRINT", blueprintTitle: "Structure, design and assets", structureLabel: "SITE STRUCTURE", structureHelp: "AI-suggested sections",
            designControls: "DESIGN CONTROLS", designControlsHelp: "Adjust the concept", styleLabel: "Style", layoutLabel: "Layout", fontLabel: "Typography", motionLabel: "Motion", primaryColor: "Primary", secondaryColor: "Accent",
            applyBlueprint: "Apply to project brief", assetsLabel: "IMAGES & VISUALS", assetsHelp: "Upload references or generate a concept", uploadTitle: "Upload reference images", uploadHint: "PNG, JPG or WEBP · up to 4 images · 2 MB each",
            uploadPrivacy: "Images are attached to your project brief and shown in the preview. The selected text model does not inspect image pixels.", generateImage: "Generate concept image", blueprintFooter: "Your design is a live concept. The final scope is confirmed with KNOWME Studio.",
            continueBrief: "Continue to project details →", detailsKicker: "PROJECT REQUEST", detailsTitle: "Review your project details", detailsIntro: "The AI blueprint can pre-fill the brief. Review the choices, complete your contact details and submit your request.",
            generating: "Generating…", appliedLabel: "Applied", uploadCount: "reference image(s) selected", generatingDone: "Download the generated visual from the browser preview if needed."
        },
        hy: {
            vortexKicker: "ՆԱԽԱԳԾԻ ՈՒՂԱՐԿՈՒՄ", vortexTitle: "Ուղարկիր պատրաստած կայքդ KNOWME Studio-ին", vortexHelp: "AI-ի դիզայնը, կայքի նախադիտումը և նախագծի blueprint-ը կներառվեն խմբագրվող ZIP փաթեթում, որպեսզի KNOWME-ի թիմը շարունակի աշխատանքը։", contactName: "Անուն, ազգանուն *", contactEmail: "Էլեկտրոնային հասցե *", contactPhone: "Հեռախոս / Telegram (ըստ ցանկության)", contactCompany: "Ընկերություն / բրենդ (ըստ ցանկության)", contactDomain: "Նախընտրելի դոմեն (ըստ ցանկության)", contactConsent: "Համաձայն եմ, որ KNOWME Studio-ն ուսումնասիրի նախագիծը և կապ հաստատի ինձ հետ։", vortexSubmit: "Ուղարկել", vortexSending: "Փաթեթը պատրաստվում և ուղարկվում է…", vortexNeedDesign: "Նախ նկարագրիր կայքիդ գաղափարը AI չաթում և սպասիր, մինչև նախադիտումը թարմացվի։", vortexSuccess: "Նախագիծ #{id}-ը ուղարկվեց KNOWME Studio-ին։ Խմբագրվող ZIP-ը պատրաստ է Admin Dashboard-ում։", vortexPackageWarning: "Նախագիծն ընդունվել է, բայց ZIP-ը չհաջողվեց ստեղծել։ Ստուգիր սերվերի log-ը։", vortexFailure: "Նախագիծը չհաջողվեց ուղարկել։ Ստուգիր պարտադիր դաշտերը և կրկին փորձիր։",
            builderTitle: "Ստեղծիր քո կայքը AI-ի օգնությամբ",
            builderIntro: "Նկարագրիր գաղափարդ, միասին ձևավորենք դիզայնը և հետևիր, թե ինչպես է կայքի նախադիտումը թարմացվում նախագծային պլանի հետ։",
            ready: "ՊԱՏՐԱՍՏ Է", thinking: "KNOWME AI-ն մտածում է…", failed: "Հարցումը չհաջողվեց։ Կրկին փորձիր։",
            imageWorking: "Գեներացվում է կոնցեպտային նկար…", imageReady: "Նկարը ստեղծվել և կցվել է նախագծի հայտին։", imageAttachFailed: "Նկարը երևում է նախադիտման մեջ, բայց չկցվեց հայտին։ Վերբեռնիր այն առանձին կամ հեռացրու մեկ այլ նկար։", imageFailed: "Նկարների գեներացումը հիմա հասանելի չէ։",
            previewKicker: "ԿԱՅՔԻ ԿԵՆԴԱՆԻ ՆԱԽԱԴԻՏՈՒՄ", previewTitle: "Քո կայքը ձևավորվում է", live: "ԿԵՆԴԱՆԻ ՆԱԽԱԴԻՏՈՒՄ",
            previewNote: "Ինտերակտիվ կոնցեպտ · դեռ հրապարակված կայք չէ", blueprintPending: "Սպասում ենք առաջին դիզայնին", blueprintReady: "Blueprint-ը թարմացվել է",
            structureEmpty: "Կայքի կառուցվածքն ու բաժինները կհայտնվեն AI-ի առաջին պատասխանից հետո։", applied: "Blueprint-ը փոխանցվել է նախագծի հայտին։",
            uploadError: "Ընտրիր առավելագույնը 4 PNG, JPG կամ WEBP պատկեր՝ յուրաքանչյուրը մինչև 2 ՄԲ (ընդհանուր՝ 8 ՄԲ)։", uploading: "Ստուգվում են պատկերները…", removed: "Հեռացնել պատկերը",
            send: "Ուղարկել", modelLabel: "AI ԴԻԶԱՅՆԻ ՇԱՐԺԻՉ", modelNote: "Հասանելի մոդելներ · հասանելիությունն ու սահմանաչափերը կարող են փոխվել", chatTitle: "KNOWME AI", chatSubtitle: "Քո դիզայնի գործընկերը",
            welcome: "Պատմիր բիզնեսիդ, լսարանի և այն զգացողության մասին, որը պետք է փոխանցի կայքդ։ Ես կկազմեմ դիզայնի blueprint և կենդանի կոնցեպտ։",
            suggestBusiness: "Բիզնեսի կայք", suggestPortfolio: "Ստեղծագործական պորտֆոլիո", suggestFuturistic: "Ֆուտուրիստական landing page", inputLabel: "Նկարագրիր կայքիդ գաղափարը", inputPlaceholder: "Նկարագրիր այն կայքը, որը ցանկանում ես ստեղծել…",
            composerHint: "AI-ն ստեղծում է blueprint, ոչ թե գործարկվող կոդ։", privacyNote: "Մի՛ մուտքագրիր գաղտնաբառեր, վճարային կամ գաղտնի տվյալներ։",
            blueprintKicker: "ՆԱԽԱԳԾԻ BLUEPRINT", blueprintTitle: "Կառուցվածք, դիզայն և պատկերներ", structureLabel: "ԿԱՅՔԻ ԿԱՌՈՒՑՎԱԾՔ", structureHelp: "AI-ի առաջարկած բաժիններ",
            designControls: "ԴԻԶԱՅՆԻ ԿԱՐԳԱՎՈՐՈՒՄՆԵՐ", designControlsHelp: "Փոխիր կոնցեպտը", styleLabel: "Ոճ", layoutLabel: "Դասավորություն", fontLabel: "Տառատեսակ", motionLabel: "Անիմացիա", primaryColor: "Հիմնական", secondaryColor: "Շեշտադրում",
            applyBlueprint: "Կիրառել նախագծի հայտում", assetsLabel: "ՆԿԱՐՆԵՐ ԵՎ ՎԻԶՈՒԱԼՆԵՐ", assetsHelp: "Վերբեռնիր օրինակներ կամ գեներացրու կոնցեպտ", uploadTitle: "Վերբեռնել հղումային նկարներ", uploadHint: "PNG, JPG կամ WEBP · մինչև 4 նկար · 2 ՄԲ յուրաքանչյուրը",
            uploadPrivacy: "Նկարները կկցվեն նախագծի հայտին և կցուցադրվեն նախադիտման մեջ։ Ընտրված տեքստային մոդելը չի վերլուծում նկարի պիքսելները։", generateImage: "Գեներացնել կոնցեպտային նկար", blueprintFooter: "Դիզայնը կենդանի կոնցեպտ է։ Վերջնական ծավալը կհաստատվի KNOWME Studio-ի հետ։",
            continueBrief: "Անցնել նախագծի մանրամասներին →", detailsKicker: "ՆԱԽԱԳԾԻ ՀԱՅՏ", detailsTitle: "Ստուգիր նախագծի տվյալները", detailsIntro: "AI blueprint-ը կարող է լրացնել հայտի դաշտերը։ Ստուգիր ընտրությունները, լրացրու կապի տվյալները և ուղարկիր հայտը։",
            generating: "Գեներացվում է…", appliedLabel: "Կիրառված է", uploadCount: "հղումային նկար ընտրված", generatingDone: "Անհրաժեշտության դեպքում ներբեռնիր գեներացված նկարը բրաուզերի նախադիտումից։"
        },
        ru: {
            vortexKicker: "ОТПРАВКА ПРОЕКТА", vortexTitle: "Отправьте готовый сайт в KNOWME Studio", vortexHelp: "AI-дизайн, предпросмотр сайта и blueprint будут собраны в редактируемый ZIP-пакет для команды KNOWME.", contactName: "Ваше имя *", contactEmail: "Электронная почта *", contactPhone: "Телефон / Telegram (необязательно)", contactCompany: "Компания / бренд (необязательно)", contactDomain: "Предпочитаемый домен (необязательно)", contactConsent: "Я согласен(на), что KNOWME Studio рассмотрит проект и свяжется со мной.", vortexSubmit: "Отправить", vortexSending: "Подготовка и отправка…", vortexNeedDesign: "Сначала опишите сайт в чате AI и дождитесь обновления предпросмотра.", vortexSuccess: "Проект #{id} отправлен в KNOWME Studio. Редактируемый ZIP доступен в Admin Dashboard.", vortexPackageWarning: "Проект получен, но ZIP создать не удалось. Проверьте журнал сервера.", vortexFailure: "Не удалось отправить проект. Проверьте обязательные поля и повторите попытку.",
            builderTitle: "Создайте сайт с помощью ИИ",
            builderIntro: "Опишите свою идею, вместе настройте дизайн и наблюдайте, как обновляется предварительный просмотр сайта по мере развития плана проекта.",
            ready: "ГОТОВО", thinking: "KNOWME AI думает…", failed: "Не удалось выполнить запрос. Попробуйте ещё раз.",
            imageWorking: "Создаём концептуальное изображение…", imageReady: "Изображение создано и добавлено к заявке проекта.", imageAttachFailed: "Изображение видно в предпросмотре, но не удалось прикрепить его к заявке. Загрузите его отдельно или удалите другое изображение.", imageFailed: "Генерация изображений сейчас недоступна.",
            previewKicker: "ЖИВОЙ САЙТ", previewTitle: "Ваш сайт обретает форму", live: "ПРЕДПРОСМОТР",
            previewNote: "Интерактивная концепция · сайт ещё не опубликован", blueprintPending: "Ожидаем первый дизайн", blueprintReady: "Blueprint обновлён",
            structureEmpty: "Структура страниц и план контента появятся после первого ответа AI.", applied: "Blueprint применён к заявке проекта.",
            uploadError: "Выберите до 4 изображений PNG, JPG или WEBP, до 2 МБ каждое (8 МБ всего).", uploading: "Проверяем изображения…", removed: "Удалить изображение",
            send: "Отправить", modelLabel: "ДВИЖОК AI-ДИЗАЙНА", modelNote: "Доступные модели · доступность и ограничения могут меняться", chatTitle: "KNOWME AI", chatSubtitle: "Ваш партнёр по дизайну",
            welcome: "Расскажите о бизнесе, аудитории и ощущении, которое должен передавать сайт. Я превращу описание в дизайн-план и живую концепцию.",
            suggestBusiness: "Сайт компании", suggestPortfolio: "Портфолио", suggestFuturistic: "Футуристический лендинг", inputLabel: "Опишите идею сайта", inputPlaceholder: "Опишите сайт, который хотите создать…",
            composerHint: "AI создаёт blueprint, а не исполняемый код.", privacyNote: "Не вводите пароли, платёжные данные или конфиденциальную информацию.",
            blueprintKicker: "ПЛАН ПРОЕКТА", blueprintTitle: "Структура, дизайн и материалы", structureLabel: "СТРУКТУРА САЙТА", structureHelp: "Предложенные AI-разделы",
            designControls: "НАСТРОЙКИ ДИЗАЙНА", designControlsHelp: "Настройте концепцию", styleLabel: "Стиль", layoutLabel: "Макет", fontLabel: "Типографика", motionLabel: "Анимация", primaryColor: "Основной", secondaryColor: "Акцент",
            applyBlueprint: "Применить к заявке", assetsLabel: "ИЗОБРАЖЕНИЯ И ВИЗУАЛЫ", assetsHelp: "Загрузите референсы или создайте концепцию", uploadTitle: "Загрузить изображения-референсы", uploadHint: "PNG, JPG или WEBP · до 4 изображений · 2 МБ каждое",
            uploadPrivacy: "Изображения прикрепляются к заявке и показываются в предпросмотре. Выбранная текстовая модель не анализирует пиксели изображений.", generateImage: "Создать концепт-изображение", blueprintFooter: "Это живая концепция. Финальный объём проекта подтверждается с KNOWME Studio.",
            continueBrief: "Перейти к данным проекта →", detailsKicker: "ЗАЯВКА ПРОЕКТА", detailsTitle: "Проверьте данные проекта", detailsIntro: "AI blueprint может заполнить поля заявки. Проверьте выбор, укажите контакты и отправьте запрос.",
            generating: "Создаём…", appliedLabel: "Применено", uploadCount: "изображений-референсов выбрано", generatingDone: "При необходимости скачайте сгенерированное изображение из предпросмотра браузера."
        }
    };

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
    let uploadedImageDataUrl = "";
    let isSending = false;
    let isSubmitting = false;
    let hasAiDesign = false;
    let currentPreviewHtml = "";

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
            description: get("description")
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

    function getSafeImageSource() {
        for (const candidate of [generatedImageDataUrl, uploadedImageDataUrl]) {
            if (typeof candidate === "string" && /^data:image\/(jpeg|webp|png);base64,[A-Za-z0-9+/=]+$/.test(candidate)) return candidate;
        }
        return "";
    }

    function renderPreview() {
        if (!previewFrame) return;
        const primary = validColor(design.primary_color, "#5a9cff");
        const secondary = validColor(design.secondary_color, "#a17bff");
        const brand = escapeHtml(design.brand_name || "Your Brand");
        const title = escapeHtml(design.hero_title);
        const subtitle = escapeHtml(design.hero_subtitle);
        const cta = escapeHtml(design.cta_label);
        const sectionCards = (design.sections || []).slice(0, 5).map((section, index) => `
            <article class="feature-card"><span class="card-index">0${index + 1}</span><h3>${escapeHtml(section.title)}</h3><p>${escapeHtml(section.description)}</p></article>
        `).join("");
        const image = getSafeImageSource();
        const heroVisual = image
            ? `<div class="hero-image"><img src="${image}" alt="Website visual concept"></div>`
            : `<div class="hero-orbit" aria-hidden="true"><span></span><i></i><b></b></div>`;
        const style = design.design_style;
        const font = design.font_style === "editorial" ? "Georgia,serif" : design.font_style === "technical" ? "'Courier New',monospace" : design.font_style === "geometric" ? "Arial,sans-serif" : "Inter,Arial,sans-serif";
        const background = style === "minimal" ? "#f5f6f8" : style === "luxury" ? "#15110f" : style === "corporate" ? "#edf3f9" : style === "creative" ? "#f4eefb" : style === "futuristic" ? "#071326" : "#0b1526";
        const foreground = ["minimal", "corporate", "creative"].includes(style) ? "#172338" : "#f3f7ff";
        const muted = ["minimal", "corporate", "creative"].includes(style) ? "#52637a" : "#a8bad3";
        const navLabels = {
            en: { home: "Home", about: "About", services: "Services", projects: "Projects", pricing: "Pricing", blog: "Blog", contact: "Contact", faq: "FAQ", shop: "Shop", other: "More" },
            hy: { home: "Գլխավոր", about: "Մեր մասին", services: "Ծառայություններ", projects: "Նախագծեր", pricing: "Գներ", blog: "Բլոգ", contact: "Կապ", faq: "ՀՏՀ", shop: "Խանութ", other: "Այլ" },
            ru: { home: "Главная", about: "О нас", services: "Услуги", projects: "Проекты", pricing: "Цены", blog: "Блог", contact: "Контакты", faq: "Вопросы", shop: "Магазин", other: "Другое" }
        }[langCode];
        const navItems = (design.required_pages || ["home", "about", "services", "contact"]).slice(0, 4).map((item) => `<span>${escapeHtml(navLabels[item] || item.replace(/-/g, " "))}</span>`).join("");
        const motion = design.animation_level === "none" ? "none" : design.animation_level === "expressive" ? "float 4.5s ease-in-out infinite" : "float 8s ease-in-out infinite";
        const doc = `<!doctype html><html lang="${langCode}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; img-src data:; style-src 'unsafe-inline'; font-src 'none'; form-action 'none'; base-uri 'none'"><style>
            *{box-sizing:border-box}html,body{margin:0;min-height:100%;font-family:${font};background:${background};color:${foreground};}body{overflow-x:hidden} .site{min-height:100vh;padding:24px clamp(18px,5vw,60px) 38px;position:relative;overflow:hidden}.site:before{content:"";position:absolute;inset:-15%;pointer-events:none;background:radial-gradient(circle at 75% 16%,${secondary}28,transparent 32%),radial-gradient(circle at 15% 64%,${primary}24,transparent 33%);filter:blur(10px)}header,.hero,.features,footer{position:relative;z-index:1}.nav{display:flex;align-items:center;justify-content:space-between;gap:12px;padding:7px 0 25px}.brand{font-size:15px;font-weight:900;letter-spacing:.12em}.nav-items{display:flex;gap:clamp(7px,2vw,22px);color:${muted};font-size:9px;text-transform:capitalize}.nav-items span{white-space:nowrap;cursor:default;transition:color .22s ease,transform .22s ease}.nav-items span:hover{color:${foreground};transform:translateY(-1px)}.nav-cta{border:1px solid ${primary}88;border-radius:999px;padding:8px 12px;color:${foreground};font-size:9px;background:${primary}12;box-shadow:0 4px 16px ${primary}12;transition:transform .22s ease,background .22s ease,box-shadow .22s ease}.nav-cta:hover{transform:translateY(-2px);background:${primary}22;box-shadow:0 8px 22px ${primary}20}.hero{display:grid;grid-template-columns:1.05fr .95fr;align-items:center;gap:25px;min-height:300px;padding:22px 0 38px}.hero>div:first-child{animation:riseIn .75s cubic-bezier(.2,.7,.25,1) both}.hero-orbit,.hero-image{box-shadow:0 20px 55px rgba(0,0,0,.13),inset 0 1px 0 rgba(255,255,255,.08)}@keyframes riseIn{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:translateY(0)}}.kicker{color:${primary};font-size:8px;font-weight:900;letter-spacing:.2em;text-transform:uppercase}.hero h1{max-width:520px;margin:13px 0;font-size:clamp(28px,5vw,54px);letter-spacing:-.055em;line-height:1.02}.hero p{max-width:410px;color:${muted};font-size:12px;line-height:1.7}.button{display:inline-flex;margin-top:12px;padding:12px 17px;border-radius:8px;background:linear-gradient(120deg,${primary},${secondary});color:white;font-size:10px;font-weight:800;box-shadow:0 9px 24px ${primary}30,inset 0 1px 0 rgba(255,255,255,.22);transition:transform .24s ease,filter .24s ease,box-shadow .24s ease;cursor:pointer}.button:hover{transform:translateY(-2px);filter:brightness(1.08);box-shadow:0 13px 30px ${primary}40,inset 0 1px 0 rgba(255,255,255,.24)}.button:focus-visible{outline:2px solid ${primary};outline-offset:4px}.hero-orbit,.hero-image{position:relative;min-height:230px;border-radius:22px;overflow:hidden;background:linear-gradient(135deg,${primary}22,${secondary}20);border:1px solid ${primary}44;animation:${motion}}.hero-orbit span{position:absolute;width:175px;height:175px;left:50%;top:50%;transform:translate(-50%,-50%);border:1px solid ${primary}88;border-radius:50%;box-shadow:0 0 60px ${primary}42,inset 0 0 45px ${secondary}22}.hero-orbit i{position:absolute;width:90px;height:90px;left:50%;top:50%;transform:translate(-50%,-50%);border-radius:50%;background:radial-gradient(circle at 32% 30%,#fff,${primary} 24%,${secondary} 66%,transparent 70%);filter:drop-shadow(0 0 24px ${primary})}.hero-orbit b{position:absolute;width:230px;height:70px;left:50%;top:50%;transform:translate(-50%,-50%) rotate(-24deg);border:1px solid ${secondary}88;border-radius:50%}.hero-image img{width:100%;height:100%;min-height:230px;object-fit:cover;display:block}.features{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:11px;padding:8px 0 25px}.feature-card{min-height:122px;padding:16px;border:1px solid ${primary}28;border-radius:12px;background:${["minimal","corporate","creative"].includes(style)?"#ffffffb8":"#ffffff0b"};backdrop-filter:blur(7px);transition:transform .28s ease,border-color .28s ease,box-shadow .28s ease}.feature-card:hover{transform:translateY(-4px);border-color:${primary}70;box-shadow:0 13px 30px ${primary}16}.feature-card:focus-within{outline:2px solid ${primary}70;outline-offset:3px}.card-index{color:${primary};font-size:8px;font-weight:900}.feature-card h3{margin:12px 0 6px;font-size:14px}.feature-card p{margin:0;color:${muted};font-size:10px;line-height:1.6}.bottom{display:flex;justify-content:space-between;gap:12px;padding-top:18px;border-top:1px solid ${primary}26;color:${muted};font-size:8px;text-transform:uppercase;letter-spacing:.12em}.layout-editorial .hero{grid-template-columns:1fr;gap:14px}.layout-editorial .hero-orbit,.layout-editorial .hero-image{min-height:190px;max-width:76%}.layout-grid .hero{grid-template-columns:1fr;min-height:240px}.layout-grid .features{grid-template-columns:repeat(2,minmax(0,1fr))}.layout-immersive .hero{grid-template-columns:1fr;min-height:420px;position:relative}.layout-immersive .hero>div:first-child{position:relative;z-index:2;max-width:58%}.layout-immersive .hero-orbit,.layout-immersive .hero-image{position:absolute;right:0;top:8px;width:48%;height:92%;min-height:300px;z-index:1}.layout-immersive .hero-image img{height:100%}@keyframes float{0%,100%{transform:translateY(0)}50%{transform:translateY(-7px)}}@media(max-width:620px){.site{padding:17px 15px 24px}.nav-items{display:none}.hero{grid-template-columns:1fr;gap:16px;min-height:0;padding-top:14px}.hero h1{font-size:35px}.hero-orbit,.hero-image{min-height:170px}.hero-image img{min-height:170px}.features{grid-template-columns:1fr}.layout-grid .features{grid-template-columns:1fr}.layout-editorial .hero-orbit,.layout-editorial .hero-image{max-width:100%}.layout-immersive .hero{min-height:370px}.layout-immersive .hero>div:first-child{max-width:100%}.layout-immersive .hero-orbit,.layout-immersive .hero-image{position:relative;inset:auto;width:100%;height:auto;min-height:180px}.feature-card{min-height:0}.bottom{flex-direction:column}}@media(prefers-reduced-motion:reduce){.hero-orbit,.hero-image{animation:none!important}}
            </style></head><body><main class="site layout-${design.layout_style}"><header class="nav"><div class="brand">${brand.toUpperCase()}</div><nav class="nav-items">${navItems}</nav><span class="nav-cta">${cta}</span></header><section class="hero"><div><span class="kicker">${escapeHtml(style)} / DIGITAL EXPERIENCE</span><h1>${title}</h1><p>${subtitle}</p><span class="button">${cta} ↗</span></div>${heroVisual}</section><section class="features">${sectionCards}</section><footer class="bottom"><span>Designed with KNOWME Studio</span><span>${escapeHtml(design.layout_style)} · ${escapeHtml(design.animation_level)} motion</span></footer></main></body></html>`;
        currentPreviewHtml = doc;
        previewFrame.srcdoc = doc;
        if (previewUrl) {
            const domain = projectForm.elements.preferred_domain?.value?.trim();
            previewUrl.textContent = domain || "your-domain.com";
        }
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

    async function sendChatMessage(message) {
        const text = String(message || "").trim();
        if (!text || isSending) return;
        if (text.length > 1800) {
            addMessage("assistant", t("failed"), "sp-ai-message-error");
            return;
        }
        isSending = true;
        if (sendButton) sendButton.disabled = true;
        addMessage("user", text);
        conversation.push({ role: "user", content: text });
        conversation = conversation.slice(-6);
        const waiting = addMessage("assistant", t("thinking"));

        try {
            const response = await fetch(assistantUrl, {
                method: "POST",
                credentials: "same-origin",
                headers: {
                    "Content-Type": "application/json",
                    "X-CSRFToken": csrfToken,
                    "Accept": "application/json"
                },
                body: JSON.stringify({
                    model: modelSelect?.value || root.dataset.defaultModel,
                    language: langCode,
                    messages: conversation,
                    project_context: currentFormContext(),
                    current_design: design
                })
            });
            const payload = await response.json().catch(() => ({}));
            if (!response.ok || !payload.success) {
                waiting?.remove();
                addMessage("assistant", payload.error || t("failed"), "sp-ai-message-error");
                return;
            }
            const reply = typeof payload.reply === "string" ? payload.reply : "The design has been updated.";
            if (waiting) {
                waiting.querySelector("p").textContent = reply;
                scrollChatHistoryToLatest("smooth");
            } else {
                addMessage("assistant", reply);
            }
            conversation.push({ role: "assistant", content: reply });
            conversation = conversation.slice(-6);
            const normalized = normalizeDesign(payload.design);
            if (normalized) {
                design = normalized;
                hasAiDesign = true;
                if (vortexButton) vortexButton.disabled = false;
                renderBlueprint();
                renderPreview();
            }
        } catch (error) {
            waiting?.remove();
            addMessage("assistant", t("failed"), "sp-ai-message-error");
        } finally {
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
        if (websiteHtmlPayload) websiteHtmlPayload.value = currentPreviewHtml;
    }

    projectForm.addEventListener("submit", async (event) => {
        event.preventDefault();
        if (isSubmitting) return;
        if (!hasAiDesign || !conversation.some((item) => item.role === "user")) {
            if (vortexStatus) vortexStatus.textContent = t("vortexNeedDesign");
            return;
        }
        if (!projectForm.reportValidity()) return;

        if (!currentPreviewHtml) renderPreview();
        prepareVortexPayload();
        isSubmitting = true;
        if (vortexButton) {
            vortexButton.disabled = true;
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
            if (vortexButton) {
                const label = vortexButton.querySelector("[data-sp-ai-i18n='vortexSubmit']");
                if (label) label.textContent = t("vortexSubmit");
                vortexButton.disabled = true;
            }
        } catch (error) {
            if (vortexStatus) vortexStatus.textContent = error.message || t("vortexFailure");
            if (vortexButton) {
                const label = vortexButton.querySelector("[data-sp-ai-i18n='vortexSubmit']");
                if (label) label.textContent = t("vortexSubmit");
                vortexButton.disabled = false;
            }
        } finally {
            isSubmitting = false;
        }
    });

    function updateUploadPreview() {
        if (!uploadInput || !uploadList) return;
        uploadList.replaceChildren();
        const files = Array.from(uploadInput.files || []);
        uploadedImageDataUrl = "";
        files.forEach((file, index) => {
            const item = document.createElement("div");
            item.className = "sp-ai-upload-item";
            const image = document.createElement("img");
            image.alt = "";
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
                renderPreview();
            });
            const reader = new FileReader();
            reader.onload = () => {
                if (typeof reader.result === "string") {
                    image.src = reader.result;
                    if (index === 0 && !generatedImageDataUrl) {
                        uploadedImageDataUrl = reader.result;
                        renderPreview();
                    }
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
            uploadedImageDataUrl = "";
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
            renderPreview();
            let attached = false;
            try {
                attached = await attachGeneratedImageToProject(generatedImageDataUrl);
            } catch (attachError) {
                attached = false;
            }
            if (imageStatus) imageStatus.textContent = attached ? t("imageReady") : t("imageAttachFailed");
        } catch (error) {
            if (imageStatus) imageStatus.textContent = error.message || t("imageFailed");
        } finally {
            generateImageButton.disabled = false;
        }
    });

    // Initial concept, respecting any fields restored after a server-side form error.
    if (vortexButton) vortexButton.disabled = true;
    syncDesignFromProjectForm();
    renderBlueprint();
    renderPreview();
})();
