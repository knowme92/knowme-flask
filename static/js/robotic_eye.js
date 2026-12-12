import * as THREE from "./vendor/three.module.js";

import { GLTFLoader } from
    "./vendor/GLTFLoader.js";

import { RoomEnvironment } from
    "./vendor/RoomEnvironment.js";
(() => {
    "use strict";
    const homeProfile = window.KnowmeHomePerformance || {};
    const eyeWidth = Math.max(1, window.innerWidth || 1);
    const eyeCoarsePointer = window.matchMedia?.("(pointer: coarse)").matches ?? false;
    const eyeDeviceClass = eyeCoarsePointer && eyeWidth <= 700 ? "phone"
        : eyeWidth <= 1024 ? "tablet" : "desktop";
    const eyePixelRatio = Number(homeProfile.eyePixelRatio)
        || (eyeDeviceClass === "phone" ? 0.82 : eyeDeviceClass === "tablet" ? 1.0 : 1.25);
    const eyeAntialias = typeof homeProfile.eyeAntialias === "boolean"
        ? homeProfile.eyeAntialias : eyeDeviceClass === "desktop";
    const eyePowerPreference = homeProfile.eyePowerPreference || "low-power";
    const eyeEnvironmentMap = typeof homeProfile.eyeEnvironmentMap === "boolean"
        ? homeProfile.eyeEnvironmentMap : eyeDeviceClass === "desktop";

    const canvas = document.getElementById("roboticEyeCanvas");
    if (!canvas) {
        console.warn("[KNOWME Eye] Canvas #roboticEyeCanvas was not found.");
        return;
    }
    canvas.setAttribute("aria-busy", "true");
    console.info("[KNOWME Eye] Renderer module started.");

    const stage = canvas.closest(".robotic-eye-stage");
    if (!stage) {
        canvas.setAttribute("aria-busy", "false");
        console.error("[KNOWME Eye] .robotic-eye-stage was not found.");
        return;
    }

    const modelUrl = stage.dataset.modelUrl;
    const statusLabel = stage.querySelector(".robotic-eye-label span:last-child");
    const statusWrap = stage.querySelector(".robotic-eye-label");

    function setStatus(message, failed = false) {
        if (statusLabel) statusLabel.textContent = message;
        if (statusWrap) statusWrap.classList.toggle("is-error", failed);
    }

    setStatus("LOADING ROBOTIC EYE · INITIALIZING");

    if (!modelUrl) {
        canvas.setAttribute("aria-busy", "false");
        console.error("[KNOWME Eye] Missing data-model-url on stage.");
        setStatus("MODEL PATH MISSING", true);
        return;
    }

    let renderer;
    try {
        renderer = new THREE.WebGLRenderer({
            canvas,
            alpha: true,
            antialias: eyeAntialias,
            powerPreference: eyePowerPreference
        });
    } catch (error) {
        console.error("[KNOWME Eye] WebGL renderer could not initialize:", error);
        canvas.setAttribute("aria-busy", "false");
        setStatus("3D GRAPHICS UNAVAILABLE", true);
        return;
    }

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, eyePixelRatio));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.12;
    renderer.setClearColor(0x000000, 0);

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(38, 1, 0.05, 100);

    // Camera faces the model's front lens side (negative Z in this GLB).
    // Robotic Eye front lens faces the local negative Y axis.
// The robotic eye lens faces the local +Z axis.
camera.up.set(0, 1, 0);
camera.position.set(0, 0.04, 5.2);
camera.lookAt(0, 0, 0);

    // A procedural studio environment supplies reflections to the GLB's
    // metallic and glass-like PBR materials, similar to a model viewer HDRI.
    let pmremGenerator;
    let environmentTarget;
    if (eyeEnvironmentMap) {
        try {
            pmremGenerator = new THREE.PMREMGenerator(renderer);
            const room = new RoomEnvironment();
            environmentTarget = pmremGenerator.fromScene(room, 0.04);
            scene.environment = environmentTarget.texture;
            room.dispose();
        } catch (error) {
            console.warn("[KNOWME Eye] Studio environment setup failed; using direct lights.", error);
        }
    }

    scene.add(new THREE.HemisphereLight(0xdbe5ff, 0x15131c, 1.55));

    const keyLight = new THREE.DirectionalLight(
    0xfff4eb,
    3.0
);
keyLight.position.set(-3.5, -4.5, 3.5);
scene.add(keyLight);

const frontFill = new THREE.DirectionalLight(
    0xb8d5ff,
    2.0
);
frontFill.position.set(3.8, -5.0, 0.8);
scene.add(frontFill);

const violetRim = new THREE.PointLight(
    0x8957ff,
    20,
    10,
    2
);
violetRim.position.set(2.8, -2.0, -1.5);
scene.add(violetRim);

const blueRim = new THREE.PointLight(
    0x328cff,
    17,
    11,
    2
);
blueRim.position.set(-3.0, 1.5, 2.4);
scene.add(blueRim);

    const modelPivot = new THREE.Group();
    scene.add(modelPivot);

    let modelReady = false;
    let loadedModel = null;
    let animationFrame = 0;
    let isIntersecting = true;
    let isPageVisible = !document.hidden;
    let disposed = false;
    // Camera orbit controls
    let cameraDistance = 5.2;

    let orbitAzimuth = 0;
    let orbitPolar = Math.PI / 2;

    let isDragging = false;

    let lastPointerX = 0;
    let lastPointerY = 0;
    let modelRadius = 1.35;

    // Cursor-local surface response. The hit point is raycast from the actual
    // canvas pointer coordinates, so the deformation centre never drifts away
    // from the cursor or uses a hard-coded screen-space offset.
    const eyeRaycaster = new THREE.Raycaster();
    const eyePointerNdc = new THREE.Vector2();
    const deformableMeshes = [];
    const deformationRecords = new Map();
    let deformationObject = null;
    const deformationPoint = new THREE.Vector3();
    const deformationNormal = new THREE.Vector3(0, 0, 1);
    let deformationStrength = 0;
    let targetDeformationStrength = 0;

    const reducedMotion = window.matchMedia?.("(prefers-reduced-motion: reduce)").matches ?? false;
    const clock = new THREE.Clock();

    const loader = new GLTFLoader();
    setStatus("LOADING ROBOTIC EYE");

    let modelLoadStarted = false;
    const startModelLoad = () => {
        if (modelLoadStarted || disposed) return;
        modelLoadStarted = true;
        loader.load(
            modelUrl,
            (gltf) => {
                if (disposed) return;
                try {
                const model = gltf.scene;
                loadedModel = model;
                model.updateMatrixWorld(true);

                const bounds = new THREE.Box3().setFromObject(model);
                if (bounds.isEmpty()) {
                    canvas.setAttribute("aria-busy", "false");
                    setStatus("MODEL HAS NO VISIBLE MESH", true);
                    console.error("[KNOWME Eye] The GLB loaded but contains no measurable geometry.");
                    return;
                }

                const size = bounds.getSize(new THREE.Vector3());
                const center = bounds.getCenter(new THREE.Vector3());
                const maxDimension = Math.max(size.x, size.y, size.z);
                if (!Number.isFinite(maxDimension) || maxDimension <= 0) {
                    canvas.setAttribute("aria-busy", "false");
                    setStatus("INVALID MODEL DIMENSIONS", true);
                    return;
                }

                // The Sketchfab GLB has a small root transform. Normalize its
                // overall size without changing its internal mesh/material setup.
                model.position.sub(center);
                const targetSize = 2.65;
                const normalizationScale = targetSize / maxDimension;
                model.scale.multiplyScalar(normalizationScale);
                modelPivot.add(model);
                model.updateMatrixWorld(true);

                // Add the core model before optional LED/material polish.
                // A cosmetic material issue must never leave the entire eye invisible.
                try {
    model.traverse((object) => {

        if (!object.isMesh) return;

        object.frustumCulled = true;
        object.castShadow = false;
        object.receiveShadow = false;

        const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];

        for (const material of materials) {

            if (!material) continue;

            if ("envMapIntensity" in material) {
                material.envMapIntensity =
                    material.metalness > 0.35 ? 1.35 : 1.0;
            }

            material.needsUpdate = true;
        }

    });
    // =====================================================
    // RESTORE ORIGINAL RED LED TEXTURE
    // =====================================================

    // =====================================================
    // FIND AND RESTORE ORIGINAL RED LED MESH
    // =====================================================

    const ledMeshes = [];

    model.traverse((object) => {

        if (!object.isMesh) return;

        const materials = Array.isArray(object.material)
            ? object.material
            : [object.material];

        // Find the original LED material instead of relying
        // on an exact mesh name.
        const ledMaterial = materials.find(
            material =>
                material &&
                String(material.name || "").trim().toLowerCase() === "light"
        );

        if (!ledMaterial) return;

        ledMeshes.push(object);

        object.visible = true;
        object.frustumCulled = false;

        if (ledMaterial.emissiveMap) {

        // Preserve original embedded red LED texture.
        ledMaterial.emissiveMap.colorSpace =
            THREE.SRGBColorSpace;

        ledMaterial.emissiveMap.needsUpdate = true;

    } else {

        console.error(
            "[KNOWME Eye] Light material has no emissive texture."
        );

    }

    if (ledMaterial.emissive) {
        ledMaterial.emissive.setRGB(1, 1, 1);
        ledMaterial.emissiveIntensity = 2.5;
        ledMaterial.toneMapped = false;
        // Draw LED geometry above the dark lens geometry.
        ledMaterial.depthTest = false;
        ledMaterial.depthWrite = false;
        ledMaterial.needsUpdate = true;
    }
    object.renderOrder = 100;


    });

    if (ledMeshes.length > 0) {

        console.info(
            "[KNOWME Eye] Original LED meshes restored:",
            ledMeshes.map(mesh => ({
                name: mesh.name,
                material: "Light",
                textureLoaded: !!ledMeshes.length
            }))
        );

    } else {

        console.error(
            "[KNOWME Eye] No mesh using the Light material was found."
        );

        model.traverse((object) => {

            if (!object.isMesh) return;

            console.log(
                "[KNOWME Eye] Available mesh:",
                object.name,
                Array.isArray(object.material)
                    ? object.material.map(m => m?.name)
                    : object.material?.name
            );

        });

    }

                } catch (materialError) {
                    console.warn("[KNOWME Eye] Optional LED/material enhancement failed; showing the base model.", materialError);
                }

                model.updateMatrixWorld(true);
                const normalizedBounds = new THREE.Box3().setFromObject(model);
                const normalizedSphere = normalizedBounds.getBoundingSphere(new THREE.Sphere());
                buildDeformationTargets(model);
                modelReady = true;
                modelRadius = Number.isFinite(normalizedSphere.radius) && normalizedSphere.radius > 0
                    ? normalizedSphere.radius
                    : targetSize * 0.5;
                fitCamera();
                canvas.setAttribute("aria-busy", "false");
                setStatus("KNOWME · VISUAL INTELLIGENCE");
                renderOnce();
                startRendering();
                console.info("[KNOWME Eye] GLB loaded successfully.", {
                    url: modelUrl,
                    meshes: countMeshes(model),
                    materials: countMaterials(model),
                    sourceDimensions: size.toArray(),
                    normalizationScale,
                    normalizedRadius: modelRadius
                });
                } catch (error) {
                    canvas.setAttribute("aria-busy", "false");
                    setStatus("3D MODEL INITIALIZATION FAILED", true);
                    console.error("[KNOWME Eye] Model initialization failed:", error);
                }
            },
            (event) => {
                if (event.total > 0) {
                    const percent = Math.round((event.loaded / event.total) * 100);
                    setStatus(`LOADING ROBOTIC EYE · ${percent}%`);
                }
            },
            (error) => {
                if (disposed) return;
                canvas.setAttribute("aria-busy", "false");
                setStatus("3D MODEL COULD NOT LOAD", true);
                console.error("[KNOWME Eye] GLB load failed. Check the URL and Network tab:", modelUrl, error);
            }
        );

    };

    function countMeshes(root) {
        let count = 0;
        root.traverse((node) => { if (node.isMesh) count += 1; });
        return count;
    }

    function countMaterials(root) {
        const found = new Set();
        root.traverse((node) => {
            if (!node.isMesh) return;
            for (const material of (Array.isArray(node.material) ? node.material : [node.material])) {
                if (material) found.add(material);
            }
        });
        return found.size;
    }
    function buildDeformationTargets(root) {
        deformableMeshes.length = 0;
        deformationRecords.clear();

        root.traverse((object) => {
            if (!object.isMesh || !object.geometry?.getAttribute("position")) return;

            const materialNames = (Array.isArray(object.material) ? object.material : [object.material])
                .filter(Boolean)
                .map((material) => material.name || "")
                .join(" ");
            const descriptor = `${object.name || ""} ${materialNames}`.toLowerCase();

            // Respond on the actual optical/eye surfaces, not on distant
            // decorative parts of the mechanical housing.
            if (!/(eyeball|lens|glass|light)/i.test(descriptor)) return;

            // Give each interactive mesh its own position buffer so the
            // deformation does not mutate shared GLTF geometry elsewhere.
            object.geometry = object.geometry.clone();
            const geometry = object.geometry;
            const position = geometry.getAttribute("position");
            deformationRecords.set(object, {
                geometry,
                position,
                basePositions: new Float32Array(position.array),
                wasDeformed: false
            });
            deformableMeshes.push(object);
        });

        console.info("[KNOWME Eye] Cursor deformation targets prepared:",
            deformableMeshes.map((mesh) => mesh.name));
    }

    function setDeformationFromPointer(event) {
        if (!modelReady || !deformableMeshes.length || !renderer) return;

        const rect = canvas.getBoundingClientRect();
        if (rect.width <= 0 || rect.height <= 0) return;

        // NDC derives directly from the canvas bounds, not the page or stage,
        // preventing the common offset caused by using window coordinates.
        eyePointerNdc.set(
            ((event.clientX - rect.left) / rect.width) * 2 - 1,
            -(((event.clientY - rect.top) / rect.height) * 2 - 1)
        );

        camera.updateMatrixWorld();
        modelPivot.updateMatrixWorld(true);
        eyeRaycaster.setFromCamera(eyePointerNdc, camera);
        const intersections = eyeRaycaster.intersectObjects(deformableMeshes, false);
        const hit = intersections[0];

        if (!hit || !hit.face) {
            targetDeformationStrength = 0;
            return;
        }

        deformationObject = hit.object;
        deformationPoint.copy(hit.object.worldToLocal(hit.point.clone()));
        deformationNormal.copy(hit.face.normal).normalize();
        targetDeformationStrength = 1;
    }

    function releaseLocalDeformation() {
        targetDeformationStrength = 0;
    }

    function updateLocalDeformation(deltaSeconds) {
        if (!deformationRecords.size) return;

        // The cursor centre is updated immediately; only the indentation
        // strength eases in/out. This avoids a visible lag or displaced centre.
        deformationStrength = THREE.MathUtils.damp(
            deformationStrength,
            targetDeformationStrength,
            18,
            deltaSeconds
        );
        if (deformationStrength < 0.001 && targetDeformationStrength === 0) {
            deformationStrength = 0;
        }

        for (const [object, record] of deformationRecords) {
            const active = object === deformationObject && deformationStrength > 0;
            if (!active && !record.wasDeformed) continue;

            const array = record.position.array;
            if (!active) {
                array.set(record.basePositions);
                record.wasDeformed = false;
            } else {
                const worldScale = object.getWorldScale(new THREE.Vector3());
                const localScale = Math.max(0.0001, (Math.abs(worldScale.x) + Math.abs(worldScale.y) + Math.abs(worldScale.z)) / 3);
                const radius = (modelRadius * 0.19) / localScale;
                const maxDepth = (modelRadius * 0.045) / localScale;
                const radiusSquared = radius * radius;
                const base = record.basePositions;

                for (let i = 0; i < array.length; i += 3) {
                    const dx = base[i] - deformationPoint.x;
                    const dy = base[i + 1] - deformationPoint.y;
                    const dz = base[i + 2] - deformationPoint.z;
                    const distanceSquared = dx * dx + dy * dy + dz * dz;

                    if (distanceSquared >= radiusSquared) {
                        array[i] = base[i];
                        array[i + 1] = base[i + 1];
                        array[i + 2] = base[i + 2];
                        continue;
                    }

                    const normalizedDistance = Math.sqrt(distanceSquared) / radius;
                    const falloffBase = Math.max(0, 1 - normalizedDistance * normalizedDistance);
                    const falloff = falloffBase * falloffBase;
                    const depth = maxDepth * falloff * deformationStrength;

                    // A shallow, soft indentation follows the raycast surface
                    // normal at the exact cursor hit point.
                    array[i] = base[i] - deformationNormal.x * depth;
                    array[i + 1] = base[i + 1] - deformationNormal.y * depth;
                    array[i + 2] = base[i + 2] - deformationNormal.z * depth;
                }
                record.wasDeformed = true;
            }

            record.position.needsUpdate = true;
            record.geometry.computeVertexNormals();
            record.geometry.computeBoundingSphere();
        }

        if (deformationStrength === 0 && targetDeformationStrength === 0) {
            deformationObject = null;
        }
    }

    function updateOrbitCamera() {

    const sinPolar = Math.sin(orbitPolar);

    camera.position.set(
        cameraDistance * sinPolar * Math.sin(orbitAzimuth),
        cameraDistance * Math.cos(orbitPolar),
        cameraDistance * sinPolar * Math.cos(orbitAzimuth)
    );

    camera.up.set(0, 1, 0);
    camera.lookAt(0, 0, 0);
}
    function fitCamera() {

    const width = Math.max(1, stage.clientWidth);
    const height = Math.max(1, stage.clientHeight);

    const aspect = width / height;

    const verticalFov = THREE.MathUtils.degToRad(camera.fov);

    const horizontalFov = 2 * Math.atan(
        Math.tan(verticalFov / 2) * aspect
    );

    const limitingFov = Math.min(
        verticalFov,
        horizontalFov
    );

    const distance =
        modelRadius / Math.sin(limitingFov / 2);

    // A further ~5% enlargement over R11, retaining the existing viewport guard.
    cameraDistance = Math.max(3.15, distance * 0.94);

    camera.aspect = aspect;
    camera.updateProjectionMatrix();

    updateOrbitCamera();
}

    function resize() {
        if (disposed) return;
        const width = Math.max(1, stage.clientWidth);
        const height = Math.max(1, stage.clientHeight);
        renderer.setSize(width, height, false);
        camera.aspect = width / height;
        camera.updateProjectionMatrix();
        if (modelReady) fitCamera();
        renderOnce();
    }

    let resizeObserver = null;
    if ("ResizeObserver" in window) {
        resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(stage);
    } else {
        window.addEventListener("resize", resize, { passive: true });
    }

    // =====================================================

    // =====================================================
    // MOUSE DRAG CAMERA ORBIT
    // =====================================================

    canvas.style.cursor = "grab";

    canvas.addEventListener("pointerdown", (event) => {
        if (event.button !== 0) return;

        isDragging = true;
        lastPointerX = event.clientX;
        lastPointerY = event.clientY;
        canvas.style.cursor = "grabbing";
        canvas.setPointerCapture(event.pointerId);
        setDeformationFromPointer(event);
        event.preventDefault();
    });

    canvas.addEventListener("pointermove", (event) => {
        if (isDragging) {
            const deltaX = event.clientX - lastPointerX;
            const deltaY = event.clientY - lastPointerY;
            lastPointerX = event.clientX;
            lastPointerY = event.clientY;

            const sensitivity = 0.0045;
            orbitAzimuth -= deltaX * sensitivity;
            orbitPolar -= deltaY * sensitivity;
            orbitPolar = THREE.MathUtils.clamp(orbitPolar, 0.25, Math.PI - 0.25);
            updateOrbitCamera();
            event.preventDefault();
        }

        // Hovering alone now produces a local response on the exact surface
        // under the pointer; dragging keeps the same point locked to the cursor.
        setDeformationFromPointer(event);
        renderOnce();
    }, { passive: false });

    canvas.addEventListener("pointerleave", () => {
        if (!isDragging) releaseLocalDeformation();
    }, { passive: true });

    function stopCameraDrag(event) {

        if (!isDragging) return;

        isDragging = false;
        releaseLocalDeformation();
        canvas.style.cursor = "grab";

        if (
            event &&
            canvas.hasPointerCapture(event.pointerId)
        ) {
            canvas.releasePointerCapture(event.pointerId);
        }
    }

    canvas.addEventListener("pointerup", stopCameraDrag);
    canvas.addEventListener("pointercancel", stopCameraDrag);

    canvas.addEventListener("lostpointercapture", () => {
        isDragging = false;
        releaseLocalDeformation();
        canvas.style.cursor = "grab";
    });


    let lastMeasuredRenderTime = 0;
    function renderWithMetrics(frameTimeMs = 1000 / 60) {
        if (disposed || !renderer || !scene || !camera) return;
        const startedAt = performance.now();
        renderer.render(scene, camera);
        const renderTimeMs = performance.now() - startedAt;
        window.KnowmePerformance?.sample(
            renderer, scene, frameTimeMs, renderTimeMs,
            homeProfile.quality || "adaptive"
        );
        lastMeasuredRenderTime = renderTimeMs;
    }

    function renderOnce() {
        if (!disposed && isPageVisible && isIntersecting) renderWithMetrics();
    }

    let previousAnimationTime = 0;
    function animate(now = performance.now()) {
        animationFrame = 0;
        if (disposed || !isPageVisible || !isIntersecting) return;

        const deltaSeconds = previousAnimationTime
            ? Math.min(0.05, Math.max(0.001, (now - previousAnimationTime) / 1000))
            : 1 / 60;
        previousAnimationTime = now;

        const elapsed = clock.getElapsedTime();
        if (modelReady) {
            // Keep the eye facing forward by default. Only subtle vertical
            // floating remains; pointer response is handled locally on-surface.
            modelPivot.position.y = reducedMotion
                ? 0
                : Math.sin(elapsed * 0.72) * 0.018;
            updateLocalDeformation(deltaSeconds);
        }

        renderWithMetrics(deltaSeconds * 1000);
        animationFrame = requestAnimationFrame(animate);
    }

    function startRendering() {
        if (disposed || !modelReady || animationFrame || !isPageVisible || !isIntersecting) return;
        clock.start();
        animationFrame = requestAnimationFrame(animate);
    }

    function stopRendering() {
        if (!animationFrame) return;
        cancelAnimationFrame(animationFrame);
        animationFrame = 0;
        previousAnimationTime = 0;
    }

    let intersectionObserver = null;
    if ("IntersectionObserver" in window) {
        intersectionObserver = new IntersectionObserver(([entry]) => {
            isIntersecting = Boolean(entry?.isIntersecting);
            if (isIntersecting) {
                startModelLoad();
                renderOnce();
                startRendering();
            } else {
                stopRendering();
            }
        }, { threshold: 0.02 });
        intersectionObserver.observe(stage);
    } else {
        isIntersecting = true;
        startModelLoad();
    }

    document.addEventListener("visibilitychange", () => {
        isPageVisible = !document.hidden;
        if (isPageVisible) startRendering();
        else stopRendering();
    });

    window.addEventListener("pagehide", (event) => {
        stopRendering();
        if (event.persisted) return;
        disposed = true;
        resizeObserver?.disconnect();
        intersectionObserver?.disconnect();
        window.removeEventListener("resize", resize);
        if (loadedModel) {
            const geometries = new Set();
            const materials = new Set();
            const textures = new Set();
            loadedModel.traverse((object) => {
                if (object.geometry) geometries.add(object.geometry);
                const list = Array.isArray(object.material)
                    ? object.material
                    : (object.material ? [object.material] : []);
                for (const material of list) {
                    materials.add(material);
                    for (const value of Object.values(material)) {
                        if (value && value.isTexture) textures.add(value);
                    }
                }
            });
            for (const texture of textures) texture.dispose();
            for (const material of materials) material.dispose();
            for (const geometry of geometries) geometry.dispose();
        }
        if (environmentTarget) environmentTarget.dispose();
        if (pmremGenerator) pmremGenerator.dispose();
        renderer.dispose();
    });

    window.addEventListener("pageshow", (event) => {
        if (!event.persisted || disposed) return;
        isPageVisible = !document.hidden;
        isIntersecting = true;
        startModelLoad();
        resize();
        renderOnce();
        startRendering();
    });

    // Initial layout; GLB callback repeats fitCamera after bounds are known.
    resize();
})();
