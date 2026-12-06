/* KNOWME isolated live-preview renderer for approved GLB assets.
 * The page supplies only IDs attached to this project; file paths never come
 * from generated website HTML or external-agent JavaScript.
 */
import * as THREE from "./vendor/three.module.js";
import { GLTFLoader } from "./vendor/GLTFLoader.js";

(() => {
    "use strict";
    let assetMap = {};
    try {
        assetMap = JSON.parse(document.body.dataset.kn3dAssets || "{}");
    } catch (_error) {
        assetMap = {};
    }
    const entries = Array.from(document.querySelectorAll("[data-knowme-3d-asset]"));
    if (!entries.length) return;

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
        if (!modelUrl || !/^\/static\/models\/[A-Za-z0-9_.-]+\.glb$/.test(modelUrl)) {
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
        renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
        renderer.setSize(width, height, false);
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = 1.15;
        container.appendChild(renderer.domElement);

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
        const resize = () => {
            const w = Math.max(1, container.clientWidth);
            const h = Math.max(1, container.clientHeight || w * 0.56);
            camera.aspect = w / h;
            camera.updateProjectionMatrix();
            renderer.setSize(w, h, false);
        };
        const resizeObserver = "ResizeObserver" in window ? new ResizeObserver(resize) : null;
        if (resizeObserver) resizeObserver.observe(container);
        else window.addEventListener("resize", resize, { passive: true });

        loader.load(modelUrl, (gltf) => {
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
            const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
            const render = (time) => {
                animationFrame = requestAnimationFrame(render);
                if (document.hidden || time - lastFrame < 32) return;
                lastFrame = time;
                if (!reducedMotion && modelRoot) modelRoot.rotation.y += 0.0018;
                renderer.render(scene, camera);
            };
            if (reducedMotion) renderer.render(scene, camera);
            else animationFrame = requestAnimationFrame(render);
            container.addEventListener("kn-3d-dispose", () => {
                cancelAnimationFrame(animationFrame);
                if (resizeObserver) resizeObserver.disconnect();
                else window.removeEventListener("resize", resize);
                renderer.dispose();
            }, { once: true });
        }, undefined, () => {
            renderer.dispose();
            if (resizeObserver) resizeObserver.disconnect();
            else window.removeEventListener("resize", resize);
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
})();
