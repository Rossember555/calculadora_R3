/* ═══════════════════════════════════════════════════════════════
   Laboratorio Virtual PRO – Application Engine
   Multi-trace surface analysis with Plotly.js + Math.js
   ═══════════════════════════════════════════════════════════════ */

// ─── Preset Functions ───
const PRESETS = [
    { name: 'Paraboloide', expr: 'x^2 + y^2', xRange: [-3, 3], yRange: [-3, 3] },
    { name: 'Silla de Mono', expr: 'x^2 - y^2', xRange: [-3, 3], yRange: [-3, 3] },
    { name: 'Sinusoidal', expr: 'sin(x) * cos(y)', xRange: [-5, 5], yRange: [-5, 5] },
    { name: 'Ondas', expr: 'sin(sqrt(x^2 + y^2))', xRange: [-6, 6], yRange: [-6, 6] },
    { name: 'Gaussiana', expr: 'exp(-(x^2 + y^2)/2)', xRange: [-3.5, 3.5], yRange: [-3.5, 3.5] },
    { name: 'Cono', expr: 'sqrt(x^2 + y^2)', xRange: [-4, 4], yRange: [-4, 4] },
    { name: 'Exponencial', expr: 'x * exp(-(x^2 + y^2))', xRange: [-3, 3], yRange: [-3, 3] },
    { name: 'Rosquilla', expr: 'sin(x) * sin(y)', xRange: [-5, 5], yRange: [-5, 5] },
];

// ─── Configuration ───
const GRID_STEPS = 100;
const DARK_PLOTLY_LAYOUT = {
    paper_bgcolor: 'rgba(0,0,0,0)',
    plot_bgcolor: 'rgba(0,0,0,0)',
    font: { family: 'Inter, sans-serif', color: '#a0aec0', size: 11 },
};

// ─── State ───
const state = {
    x_vals: [],
    y_vals: [],
    z_data: [],
    compiledFunc: null,

    // Trace values
    kZ: 0,
    kX: 0,
    kY: 0,

    // Trace visibility
    showTraceZ: true,
    showTraceX: true,
    showTraceY: true,

    // Active trace for 2D view
    activeTrace: 'z', // 'x', 'y', or 'z'

    // Animation
    animating: false,
    animDirection: 1,
    animSpeed: 40,
    animTimer: null,

    // Active preset
    activePreset: -1,
};

// ─── Allowed symbols for math parser ───
const ALLOWED_SYMBOLS = new Set([
    'x', 'y', 'pi', 'e',
    'sin', 'cos', 'tan', 'asin', 'acos', 'atan', 'atan2',
    'sinh', 'cosh', 'tanh',
    'sqrt', 'abs', 'log', 'ln', 'exp', 'pow',
    'ceil', 'floor', 'round', 'sign', 'max', 'min',
    '^',
]);

// ─── DOM Cache ───
let els = {};

function cacheDom() {
    els = {
        funcInput: document.getElementById('funcInput'),
        graphBtn: document.getElementById('graphBtn'),
        errorMsg: document.getElementById('errorMsg'),
        xMin: document.getElementById('xMin'),
        xMax: document.getElementById('xMax'),
        yMin: document.getElementById('yMin'),
        yMax: document.getElementById('yMax'),

        sliderZ: document.getElementById('sliderZ'),
        sliderX: document.getElementById('sliderX'),
        sliderY: document.getElementById('sliderY'),
        valZ: document.getElementById('valZ'),
        valX: document.getElementById('valX'),
        valY: document.getElementById('valY'),
        checkZ: document.getElementById('checkZ'),
        checkX: document.getElementById('checkX'),
        checkY: document.getElementById('checkY'),

        traceSelect: document.getElementById('traceSelect'),

        animBtn: document.getElementById('animBtn'),
        animIcon: document.getElementById('animIcon'),
        animLabel: document.getElementById('animLabel'),

        plot3d: document.getElementById('plot3d'),
        plotContour: document.getElementById('plotContour'),
        plotTrace: document.getElementById('plotTrace'),

        badge3d: document.getElementById('badge3d'),
        badgeContour: document.getElementById('badgeContour'),
        badgeTrace: document.getElementById('badgeTrace'),

        eqDisplay: document.getElementById('eqDisplay'),

        exportBtn3d: document.getElementById('exportBtn3d'),
        exportBtnContour: document.getElementById('exportBtnContour'),
        exportBtnTrace: document.getElementById('exportBtnTrace'),
    };
}

// ─── Grid Builder ───
function rebuildGrid() {
    const xMin = parseFloat(els.xMin.value) || -3.5;
    const xMax = parseFloat(els.xMax.value) || 3.5;
    const yMin = parseFloat(els.yMin.value) || -3.5;
    const yMax = parseFloat(els.yMax.value) || 3.5;

    state.x_vals = [];
    state.y_vals = [];
    for (let i = 0; i <= GRID_STEPS; i++) {
        state.x_vals.push(xMin + i * (xMax - xMin) / GRID_STEPS);
        state.y_vals.push(yMin + i * (yMax - yMin) / GRID_STEPS);
    }
}

// ─── Math Functions ───
function validateAndCompile(expr) {
    const node = math.parse(expr);
    node.traverse(n => {
        if (n.isSymbolNode && !ALLOWED_SYMBOLS.has(n.name)) {
            throw new Error(`Símbolo desconocido: "${n.name}". Use x, y y funciones estándar.`);
        }
    });
    return node.compile();
}

function safeEval(compiled, scope) {
    try {
        const val = compiled.evaluate(scope);
        return isFinite(val) ? val : null;
    } catch {
        return null;
    }
}

function computeZ() {
    if (!state.compiledFunc) return;
    state.z_data = [];
    for (let i = 0; i < state.y_vals.length; i++) {
        const row = [];
        for (let j = 0; j < state.x_vals.length; j++) {
            row.push(safeEval(state.compiledFunc, {
                x: state.x_vals[j],
                y: state.y_vals[i],
                pi: Math.PI,
                e: Math.E,
            }));
        }
        state.z_data.push(row);
    }
}

// ─── Level Curve (Marching Squares → Continuous Paths) ───
// Uses a DEDICATED high-resolution grid for accurate level curves,
// independent of the surface plot grid.
const LEVEL_CURVE_STEPS = 400;

function computeLevelCurve(k) {
    if (!state.compiledFunc) return { x: [], y: [], z: [] };

    // Build high-resolution grid from the current domain
    const xMin = parseFloat(document.getElementById('xMin').value) || -3.5;
    const xMax = parseFloat(document.getElementById('xMax').value) || 3.5;
    const yMin = parseFloat(document.getElementById('yMin').value) || -3.5;
    const yMax = parseFloat(document.getElementById('yMax').value) || 3.5;

    const N = LEVEL_CURVE_STEPS;
    const dx = (xMax - xMin) / N;
    const dy = (yMax - yMin) / N;

    // Build x and y arrays for the high-res grid
    const xv = new Array(N + 1);
    const yv = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
        xv[i] = xMin + i * dx;
        yv[i] = yMin + i * dy;
    }

    // Evaluate function on the high-res grid
    const zd = new Array(N + 1);
    for (let i = 0; i <= N; i++) {
        zd[i] = new Array(N + 1);
        for (let j = 0; j <= N; j++) {
            zd[i][j] = safeEval(state.compiledFunc, {
                x: xv[j], y: yv[i], pi: Math.PI, e: Math.E,
            });
        }
    }

    const segments = []; // Array of [[x1,y1], [x2,y2]]

    // Interpolate crossing point on an edge
    function interp(za, zb, xa, ya, xb, yb) {
        const t = (k - za) / (zb - za);
        return [xa + t * (xb - xa), ya + t * (yb - ya)];
    }

    // Step 1: Collect line segments from each cell using marching squares
    for (let i = 0; i < N; i++) {
        for (let j = 0; j < N; j++) {
            const z00 = zd[i][j], z10 = zd[i][j + 1],
                z01 = zd[i + 1][j], z11 = zd[i + 1][j + 1];
            if (z00 == null || z10 == null || z01 == null || z11 == null) continue;

            // Classify corners: above (1) or below (0) the level k
            const c = ((z00 >= k) ? 8 : 0) | ((z10 >= k) ? 4 : 0) |
                ((z11 >= k) ? 2 : 0) | ((z01 >= k) ? 1 : 0);

            if (c === 0 || c === 15) continue;

            // Edge crossing points (computed on demand)
            const crossings = {};
            const getBottom = () => crossings.b || (crossings.b = interp(z00, z10, xv[j], yv[i], xv[j + 1], yv[i]));
            const getRight = () => crossings.r || (crossings.r = interp(z10, z11, xv[j + 1], yv[i], xv[j + 1], yv[i + 1]));
            const getTop = () => crossings.t || (crossings.t = interp(z01, z11, xv[j], yv[i + 1], xv[j + 1], yv[i + 1]));
            const getLeft = () => crossings.l || (crossings.l = interp(z00, z01, xv[j], yv[i], xv[j], yv[i + 1]));

            // Lookup table for the 16 marching squares cases
            switch (c) {
                case 1: segments.push([getLeft(), getTop()]); break;
                case 2: segments.push([getTop(), getRight()]); break;
                case 3: segments.push([getLeft(), getRight()]); break;
                case 4: segments.push([getBottom(), getRight()]); break;
                case 5:  // Saddle case
                    {
                        const avg = (z00 + z10 + z01 + z11) / 4;
                        if (avg >= k) { segments.push([getLeft(), getBottom()]); segments.push([getTop(), getRight()]); }
                        else { segments.push([getLeft(), getTop()]); segments.push([getBottom(), getRight()]); }
                    } break;
                case 6: segments.push([getBottom(), getTop()]); break;
                case 7: segments.push([getLeft(), getBottom()]); break;
                case 8: segments.push([getLeft(), getBottom()]); break;
                case 9: segments.push([getBottom(), getTop()]); break;
                case 10: // Saddle
                    {
                        const avg = (z00 + z10 + z01 + z11) / 4;
                        if (avg >= k) { segments.push([getLeft(), getTop()]); segments.push([getBottom(), getRight()]); }
                        else { segments.push([getLeft(), getBottom()]); segments.push([getTop(), getRight()]); }
                    } break;
                case 11: segments.push([getBottom(), getRight()]); break;
                case 12: segments.push([getLeft(), getRight()]); break;
                case 13: segments.push([getTop(), getRight()]); break;
                case 14: segments.push([getLeft(), getTop()]); break;
            }
        }
    }

    if (segments.length === 0) return { x: [], y: [], z: [] };

    // Step 2: Chain segments into continuous polylines
    const eps = dx * 1.2; // Tolerance based on high-res grid spacing
    const used = new Array(segments.length).fill(false);
    const paths = [];

    function dist(a, b) {
        return Math.abs(a[0] - b[0]) + Math.abs(a[1] - b[1]);
    }

    for (let start = 0; start < segments.length; start++) {
        if (used[start]) continue;
        used[start] = true;

        let path = [segments[start][0], segments[start][1]];

        // Extend forward
        let extended = true;
        while (extended) {
            extended = false;
            const tail = path[path.length - 1];
            let bestIdx = -1, bestDist = eps, bestFlip = false;
            for (let s = 0; s < segments.length; s++) {
                if (used[s]) continue;
                const d0 = dist(tail, segments[s][0]);
                const d1 = dist(tail, segments[s][1]);
                if (d0 < bestDist) { bestDist = d0; bestIdx = s; bestFlip = false; }
                if (d1 < bestDist) { bestDist = d1; bestIdx = s; bestFlip = true; }
            }
            if (bestIdx >= 0) {
                used[bestIdx] = true;
                path.push(bestFlip ? segments[bestIdx][0] : segments[bestIdx][1]);
                extended = true;
            }
        }

        // Extend backward
        extended = true;
        while (extended) {
            extended = false;
            const head = path[0];
            let bestIdx = -1, bestDist = eps, bestFlip = false;
            for (let s = 0; s < segments.length; s++) {
                if (used[s]) continue;
                const d0 = dist(head, segments[s][1]);
                const d1 = dist(head, segments[s][0]);
                if (d0 < bestDist) { bestDist = d0; bestIdx = s; bestFlip = false; }
                if (d1 < bestDist) { bestDist = d1; bestIdx = s; bestFlip = true; }
            }
            if (bestIdx >= 0) {
                used[bestIdx] = true;
                path.unshift(bestFlip ? segments[bestIdx][1] : segments[bestIdx][0]);
                extended = true;
            }
        }

        if (path.length >= 2) paths.push(path);
    }

    // Step 3: Flatten paths into Plotly-compatible arrays (null-separated)
    const rx = [], ry = [], rz = [];
    for (let p = 0; p < paths.length; p++) {
        if (p > 0) { rx.push(null); ry.push(null); rz.push(null); }
        for (const pt of paths[p]) {
            rx.push(pt[0]);
            ry.push(pt[1]);
            rz.push(k);
        }
    }

    return { x: rx, y: ry, z: rz };
}

// ─── Trace for X=k plane ───
function computeTraceX(kx) {
    const ty = [], tz = [];
    // Sample along y at x = kx
    for (let i = 0; i < state.y_vals.length; i++) {
        const val = safeEval(state.compiledFunc, {
            x: kx, y: state.y_vals[i], pi: Math.PI, e: Math.E,
        });
        if (val != null) {
            ty.push(state.y_vals[i]);
            tz.push(val);
        }
    }
    return { y: ty, z: tz };
}

// ─── Trace for Y=k plane ───
function computeTraceY(ky) {
    const tx = [], tz = [];
    for (let j = 0; j < state.x_vals.length; j++) {
        const val = safeEval(state.compiledFunc, {
            x: state.x_vals[j], y: ky, pi: Math.PI, e: Math.E,
        });
        if (val != null) {
            tx.push(state.x_vals[j]);
            tz.push(val);
        }
    }
    return { x: tx, z: tz };
}

// ─── Update K Displays ───
function updateKDisplays() {
    els.valZ.textContent = state.kZ.toFixed(2);
    els.valX.textContent = state.kX.toFixed(2);
    els.valY.textContent = state.kY.toFixed(2);
    els.sliderZ.value = state.kZ;
    els.sliderX.value = state.kX;
    els.sliderY.value = state.kY;

    // Badges
    const badges = [];
    if (state.showTraceZ) badges.push(`z=${state.kZ.toFixed(1)}`);
    if (state.showTraceX) badges.push(`x=${state.kX.toFixed(1)}`);
    if (state.showTraceY) badges.push(`y=${state.kY.toFixed(1)}`);
    const badgeText = badges.join(' | ') || '—';
    if (els.badge3d) els.badge3d.textContent = badgeText;
    if (els.badgeContour) els.badgeContour.textContent = `z = ${state.kZ.toFixed(2)}`;

    // Trace badge
    if (els.badgeTrace) {
        if (state.activeTrace === 'z') els.badgeTrace.textContent = `z = ${state.kZ.toFixed(2)}`;
        else if (state.activeTrace === 'x') els.badgeTrace.textContent = `x = ${state.kX.toFixed(2)}`;
        else els.badgeTrace.textContent = `y = ${state.kY.toFixed(2)}`;
    }
}

// ─── Main Render ───
function render() {
    if (!state.compiledFunc || !state.z_data.length) return;

    render3D();
    renderContour();
    renderTrace2D();
    updateKDisplays();
}

// ─── 3D Surface Plot ───
function render3D() {
    const traces = [];

    // Main surface
    traces.push({
        type: 'surface',
        x: state.x_vals,
        y: state.y_vals,
        z: state.z_data,
        colorscale: [
            [0, '#0c1445'],
            [0.14, '#2c1a6e'],
            [0.28, '#6b2fa0'],
            [0.42, '#4A90D9'],
            [0.56, '#1ABC9C'],
            [0.70, '#2ECC71'],
            [0.85, '#F5A623'],
            [1, '#E8D44D'],
        ],
        opacity: 0.88,
        showscale: false,
        hoverinfo: 'x+y+z',
        contours: {
            z: {
                show: true,
                usecolormap: true,
                highlightcolor: 'rgba(255,255,255,0.2)',
                project: { z: false },
            },
        },
        lighting: {
            ambient: 0.6,
            diffuse: 0.7,
            specular: 0.3,
            roughness: 0.5,
        },
    });

    const xv = state.x_vals, yv = state.y_vals;

    // Z=k plane
    if (state.showTraceZ) {
        traces.push({
            type: 'surface',
            x: [xv[0], xv[xv.length - 1]],
            y: [yv[0], yv[yv.length - 1]],
            z: [[state.kZ, state.kZ], [state.kZ, state.kZ]],
            showscale: false,
            opacity: 0.2,
            colorscale: [[0, '#E74C5A'], [1, '#E74C5A']],
            hoverinfo: 'skip',
        });

        // Z intersection curve
        const curveZ = computeLevelCurve(state.kZ);
        if (curveZ.x.length > 0) {
            traces.push({
                type: 'scatter3d',
                mode: 'lines',
                x: curveZ.x,
                y: curveZ.y,
                z: curveZ.z,
                line: { color: '#E74C5A', width: 5 },
                hoverinfo: 'x+y+z',
                name: 'z = k',
                connectgaps: false,
            });
        }
    }

    // X=k plane
    if (state.showTraceX) {
        const zFlat = state.z_data.flat().filter(v => v != null);
        const zMin = zFlat.length ? Math.min(...zFlat) : -5;
        const zMax = zFlat.length ? Math.max(...zFlat) : 5;
        traces.push({
            type: 'surface',
            x: [[state.kX, state.kX], [state.kX, state.kX]],
            y: [[yv[0], yv[yv.length - 1]], [yv[0], yv[yv.length - 1]]],
            z: [[zMin, zMin], [zMax, zMax]],
            showscale: false,
            opacity: 0.15,
            colorscale: [[0, '#4A90D9'], [1, '#4A90D9']],
            hoverinfo: 'skip',
        });

        const traceX = computeTraceX(state.kX);
        if (traceX.y.length > 0) {
            traces.push({
                type: 'scatter3d',
                mode: 'lines',
                x: traceX.y.map(() => state.kX),
                y: traceX.y,
                z: traceX.z,
                line: { color: '#4A90D9', width: 4 },
                hoverinfo: 'y+z',
                name: 'x = k',
            });
        }
    }

    // Y=k plane
    if (state.showTraceY) {
        const zFlat = state.z_data.flat().filter(v => v != null);
        const zMin = zFlat.length ? Math.min(...zFlat) : -5;
        const zMax = zFlat.length ? Math.max(...zFlat) : 5;
        traces.push({
            type: 'surface',
            x: [[xv[0], xv[xv.length - 1]], [xv[0], xv[xv.length - 1]]],
            y: [[state.kY, state.kY], [state.kY, state.kY]],
            z: [[zMin, zMax], [zMin, zMax]],
            showscale: false,
            opacity: 0.15,
            colorscale: [[0, '#2ECC71'], [1, '#2ECC71']],
            hoverinfo: 'skip',
        });

        const traceY = computeTraceY(state.kY);
        if (traceY.x.length > 0) {
            traces.push({
                type: 'scatter3d',
                mode: 'lines',
                x: traceY.x,
                y: traceY.x.map(() => state.kY),
                z: traceY.z,
                line: { color: '#2ECC71', width: 4 },
                hoverinfo: 'x+z',
                name: 'y = k',
            });
        }
    }

    const layout = {
        ...DARK_PLOTLY_LAYOUT,
        margin: { l: 0, r: 0, b: 0, t: 0 },
        scene: {
            aspectmode: 'cube',
            xaxis: {
                title: { text: 'x', font: { size: 12, color: '#718096' } },
                gridcolor: 'rgba(255,255,255,0.05)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                color: '#718096',
                backgroundcolor: 'rgba(0,0,0,0)',
            },
            yaxis: {
                title: { text: 'y', font: { size: 12, color: '#718096' } },
                gridcolor: 'rgba(255,255,255,0.05)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                color: '#718096',
                backgroundcolor: 'rgba(0,0,0,0)',
            },
            zaxis: {
                title: { text: 'z', font: { size: 12, color: '#718096' } },
                gridcolor: 'rgba(255,255,255,0.05)',
                zerolinecolor: 'rgba(255,255,255,0.1)',
                color: '#718096',
                backgroundcolor: 'rgba(0,0,0,0)',
            },
            camera: { eye: { x: 1.6, y: 1.6, z: 1.1 } },
            bgcolor: 'rgba(0,0,0,0)',
        },
        showlegend: false,
    };

    Plotly.react('plot3d', traces, layout, { responsive: true });
}

// ─── 2D Contour Map ───
function renderContour() {
    const traces = [];

    // Main contour
    traces.push({
        type: 'contour',
        x: state.x_vals,
        y: state.y_vals,
        z: state.z_data,
        colorscale: [
            [0, '#0c1445'],
            [0.14, '#2c1a6e'],
            [0.28, '#6b2fa0'],
            [0.42, '#4A90D9'],
            [0.56, '#1ABC9C'],
            [0.70, '#2ECC71'],
            [0.85, '#F5A623'],
            [1, '#E8D44D'],
        ],
        contours: {
            coloring: 'heatmap',
            showlabels: true,
            labelfont: { family: 'JetBrains Mono', size: 10, color: 'rgba(255,255,255,0.7)' },
        },
        line: { width: 0.5, color: 'rgba(255,255,255,0.12)' },
        showscale: true,
        colorbar: {
            title: { text: 'z', font: { size: 11, color: '#9ca3af' } },
            titleside: 'right',
            thickness: 12,
            len: 0.85,
            tickfont: { size: 10, color: '#718096' },
            borderwidth: 0,
            outlinewidth: 0,
        },
    });

    // Highlighted z=k contour
    if (state.showTraceZ) {
        const curve = computeLevelCurve(state.kZ);
        if (curve.x.length > 0) {
            traces.push({
                type: 'scatter',
                x: curve.x,
                y: curve.y,
                mode: 'lines',
                line: { color: '#E74C5A', width: 3 },
                showlegend: false,
                hoverinfo: 'x+y',
                name: `z = ${state.kZ.toFixed(2)}`,
                connectgaps: false,
            });
        }
    }

    // X=k line
    if (state.showTraceX) {
        traces.push({
            type: 'scatter',
            x: [state.kX, state.kX],
            y: [state.y_vals[0], state.y_vals[state.y_vals.length - 1]],
            mode: 'lines',
            line: { color: '#4A90D9', width: 2, dash: 'dash' },
            showlegend: false,
            hoverinfo: 'skip',
        });
    }

    // Y=k line
    if (state.showTraceY) {
        traces.push({
            type: 'scatter',
            x: [state.x_vals[0], state.x_vals[state.x_vals.length - 1]],
            y: [state.kY, state.kY],
            mode: 'lines',
            line: { color: '#2ECC71', width: 2, dash: 'dash' },
            showlegend: false,
            hoverinfo: 'skip',
        });
    }

    const layout = {
        ...DARK_PLOTLY_LAYOUT,
        margin: { l: 50, r: 20, b: 45, t: 10 },
        xaxis: {
            title: { text: 'x', font: { size: 12 } },
            gridcolor: 'rgba(255,255,255,0.05)',
            zerolinecolor: 'rgba(255,255,255,0.1)',
            color: '#718096',
        },
        yaxis: {
            title: { text: 'y', font: { size: 12 } },
            gridcolor: 'rgba(255,255,255,0.05)',
            zerolinecolor: 'rgba(255,255,255,0.1)',
            scaleanchor: 'x',
            color: '#718096',
        },
    };

    Plotly.react('plotContour', traces, layout, { responsive: true });
}

// ─── 2D Trace Graph ───
function renderTrace2D() {
    const traces = [];
    let titleText = '';
    let xLabel = '';
    let yLabel = 'z';

    if (state.activeTrace === 'z') {
        // z=k: show contour curve in x-y plane
        const curve = computeLevelCurve(state.kZ);
        if (curve.x.length > 0) {
            traces.push({
                type: 'scatter',
                x: curve.x,
                y: curve.y,
                mode: 'lines',
                line: { color: '#E74C5A', width: 3 },
                hoverinfo: 'x+y',
                name: `z = ${state.kZ.toFixed(2)}`,
                connectgaps: false,
            });
        }
        titleText = `Traza z = ${state.kZ.toFixed(2)}`;
        xLabel = 'x';
        yLabel = 'y';
    } else if (state.activeTrace === 'x') {
        const traceX = computeTraceX(state.kX);
        if (traceX.y.length > 0) {
            traces.push({
                type: 'scatter',
                x: traceX.y,
                y: traceX.z,
                mode: 'lines',
                line: { color: '#4A90D9', width: 3, shape: 'spline' },
                fill: 'tozeroy',
                fillcolor: 'rgba(74, 144, 217, 0.08)',
                hoverinfo: 'x+y',
                name: `x = ${state.kX.toFixed(2)}`,
            });
        }
        titleText = `Traza x = ${state.kX.toFixed(2)}`;
        xLabel = 'y';
        yLabel = 'z';
    } else {
        const traceY = computeTraceY(state.kY);
        if (traceY.x.length > 0) {
            traces.push({
                type: 'scatter',
                x: traceY.x,
                y: traceY.z,
                mode: 'lines',
                line: { color: '#2ECC71', width: 3, shape: 'spline' },
                fill: 'tozeroy',
                fillcolor: 'rgba(46, 204, 113, 0.08)',
                hoverinfo: 'x+y',
                name: `y = ${state.kY.toFixed(2)}`,
            });
        }
        titleText = `Traza y = ${state.kY.toFixed(2)}`;
        xLabel = 'x';
        yLabel = 'z';
    }

    const layout = {
        ...DARK_PLOTLY_LAYOUT,
        margin: { l: 50, r: 20, b: 45, t: 35 },
        title: {
            text: titleText,
            font: { size: 13, color: '#9ca3af' },
            x: 0.03,
            xanchor: 'left',
        },
        xaxis: {
            title: { text: xLabel, font: { size: 12 } },
            gridcolor: 'rgba(255,255,255,0.05)',
            zerolinecolor: 'rgba(255,255,255,0.1)',
            zerolinewidth: 1,
            color: '#718096',
        },
        yaxis: {
            title: { text: yLabel, font: { size: 12 } },
            gridcolor: 'rgba(255,255,255,0.05)',
            zerolinecolor: 'rgba(255,255,255,0.1)',
            zerolinewidth: 1,
            color: '#718096',
        },
        showlegend: false,
    };

    if (state.activeTrace === 'z') {
        layout.yaxis.scaleanchor = 'x';
    }

    Plotly.react('plotTrace', traces, layout, { responsive: true });
}

// ─── Animation ───
function startAnimation() {
    state.animating = true;
    els.animBtn.classList.add('playing');
    els.animIcon.textContent = '■';
    els.animLabel.textContent = 'Detener';

    const slider = state.activeTrace === 'x' ? els.sliderX :
        state.activeTrace === 'y' ? els.sliderY : els.sliderZ;
    const kMin = parseFloat(slider.min);
    const kMax = parseFloat(slider.max);
    const kStep = parseFloat(slider.step);

    state.animTimer = setInterval(() => {
        let k = state.activeTrace === 'x' ? state.kX :
            state.activeTrace === 'y' ? state.kY : state.kZ;

        k += kStep * state.animDirection;

        if (k >= kMax) { k = kMax; state.animDirection = -1; }
        else if (k <= kMin) { k = kMin; state.animDirection = 1; }

        if (state.activeTrace === 'x') state.kX = k;
        else if (state.activeTrace === 'y') state.kY = k;
        else state.kZ = k;

        render();
    }, state.animSpeed);
}

function stopAnimation() {
    state.animating = false;
    els.animBtn.classList.remove('playing');
    els.animIcon.textContent = '▶';
    els.animLabel.textContent = 'Animar';
    if (state.animTimer) {
        clearInterval(state.animTimer);
        state.animTimer = null;
    }
}

// ─── Export ───
function exportPlot(plotId) {
    Plotly.downloadImage(plotId, {
        format: 'png',
        width: 1200,
        height: 800,
        filename: `laboratorio_${plotId}_${Date.now()}`,
    });
}

// ─── Full Graph Update ───
function fullUpdate() {
    try {
        rebuildGrid();
        state.compiledFunc = validateAndCompile(els.funcInput.value);
        els.errorMsg.textContent = '';
        computeZ();

        // Update slider ranges based on z data
        const zFlat = state.z_data.flat().filter(v => v != null);
        if (zFlat.length) {
            const zMin = Math.min(...zFlat);
            const zMax = Math.max(...zFlat);
            els.sliderZ.min = Math.floor(zMin * 10) / 10;
            els.sliderZ.max = Math.ceil(zMax * 10) / 10;
            state.kZ = Math.max(parseFloat(els.sliderZ.min), Math.min(state.kZ, parseFloat(els.sliderZ.max)));
        }

        // Update equation display
        updateEquationDisplay();

        render();
    } catch (e) {
        els.errorMsg.textContent = e.message;
    }
}

function updateEquationDisplay() {
    const expr = els.funcInput.value;
    if (els.eqDisplay) {
        els.eqDisplay.innerHTML = `\\( z = ${latexify(expr)} \\)`;
        if (window.MathJax && MathJax.typeset) {
            MathJax.typeset([els.eqDisplay]);
        }
    }
}

// ─── Simple LaTeX conversion ───
function latexify(expr) {
    return expr
        .replace(/\*/g, ' \\cdot ')
        .replace(/sqrt\(([^)]+)\)/g, '\\sqrt{$1}')
        .replace(/sin\(/g, '\\sin(')
        .replace(/cos\(/g, '\\cos(')
        .replace(/tan\(/g, '\\tan(')
        .replace(/exp\(/g, '\\exp(')
        .replace(/log\(/g, '\\log(')
        .replace(/ln\(/g, '\\ln(')
        .replace(/abs\(/g, '|')
        .replace(/\^(\d+)/g, '^{$1}')
        .replace(/\^{2}/g, '^{2}')
        .replace(/pi/g, '\\pi');
}

// ─── Load Preset ───
function loadPreset(index) {
    const p = PRESETS[index];
    if (!p) return;

    state.activePreset = index;
    els.funcInput.value = p.expr;
    els.xMin.value = p.xRange[0];
    els.xMax.value = p.xRange[1];
    els.yMin.value = p.yRange[0];
    els.yMax.value = p.yRange[1];

    // Reset k values
    state.kZ = 0;
    state.kX = 0;
    state.kY = 0;

    // Update preset chip states
    document.querySelectorAll('.preset-chip').forEach((chip, i) => {
        chip.classList.toggle('active', i === index);
    });

    if (state.animating) stopAnimation();
    fullUpdate();
}

// ─── Init ───
function init() {
    cacheDom();

    // Initial load
    try {
        rebuildGrid();
        state.compiledFunc = validateAndCompile(els.funcInput.value);
        computeZ();

        const zFlat = state.z_data.flat().filter(v => v != null);
        if (zFlat.length) {
            els.sliderZ.min = Math.floor(Math.min(...zFlat) * 10) / 10;
            els.sliderZ.max = Math.ceil(Math.max(...zFlat) * 10) / 10;
        }

        updateEquationDisplay();
        render();
    } catch (e) {
        console.error('Init error:', e);
    }

    // ─── Event Listeners ───

    // Graph button
    els.graphBtn.addEventListener('click', fullUpdate);

    // Enter key
    els.funcInput.addEventListener('keydown', e => {
        if (e.key === 'Enter') fullUpdate();
    });

    // Sliders
    els.sliderZ.addEventListener('input', e => {
        state.kZ = parseFloat(e.target.value);
        render();
    });
    els.sliderX.addEventListener('input', e => {
        state.kX = parseFloat(e.target.value);
        render();
    });
    els.sliderY.addEventListener('input', e => {
        state.kY = parseFloat(e.target.value);
        render();
    });

    // Toggles
    els.checkZ.addEventListener('change', e => {
        state.showTraceZ = e.target.checked;
        render();
    });
    els.checkX.addEventListener('change', e => {
        state.showTraceX = e.target.checked;
        render();
    });
    els.checkY.addEventListener('change', e => {
        state.showTraceY = e.target.checked;
        render();
    });

    // Trace selector
    if (els.traceSelect) {
        els.traceSelect.addEventListener('change', e => {
            state.activeTrace = e.target.value;
            if (state.animating) { stopAnimation(); }
            renderTrace2D();
            updateKDisplays();
        });
    }

    // Animate
    els.animBtn.addEventListener('click', () => {
        if (state.animating) stopAnimation();
        else startAnimation();
    });

    // Speed buttons
    document.querySelectorAll('.speed-btn').forEach(btn => {
        btn.addEventListener('click', () => {
            document.querySelectorAll('.speed-btn').forEach(b => b.classList.remove('active'));
            btn.classList.add('active');
            state.animSpeed = parseInt(btn.dataset.speed);
            if (state.animating) {
                stopAnimation();
                startAnimation();
            }
        });
    });

    // Export buttons
    if (els.exportBtn3d) els.exportBtn3d.addEventListener('click', () => exportPlot('plot3d'));
    if (els.exportBtnContour) els.exportBtnContour.addEventListener('click', () => exportPlot('plotContour'));
    if (els.exportBtnTrace) els.exportBtnTrace.addEventListener('click', () => exportPlot('plotTrace'));

    // Preset chips
    document.querySelectorAll('.preset-chip').forEach((chip, i) => {
        chip.addEventListener('click', () => loadPreset(i));
    });

    // Resize handling
    window.addEventListener('resize', () => {
        if (els.plot3d) Plotly.Plots.resize(els.plot3d);
        if (els.plotContour) Plotly.Plots.resize(els.plotContour);
        if (els.plotTrace) Plotly.Plots.resize(els.plotTrace);
    });
}

// ─── Start ───
window.addEventListener('DOMContentLoaded', init);
