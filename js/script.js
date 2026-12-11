/* Cây thông Noel ASCII 3D (Bản nâng cấp HD + Realistic Lighting)
   - Lưới ký tự mật độ cao theo cả chiều ngang & chiều dọc
   - Chiếu sáng Blinn-Phong + Wrap Diffuse + Hemisphere AO + Fresnel Rim + Z-Fog
   - Ánh sáng động từ ngôi sao đỉnh & từng bóng LED hắt lên tán lá
   - Hệ thống vùng an toàn (safe-zone) đồng bộ đa màn hình giữa Canvas & CSS
   - Tối ưu bằng Structure of Arrays (SoA) & 15-bit Color Cache */
(() => {
    'use strict';

    const cv = document.getElementById('tree');
    const ctx = cv.getContext('2d');
    const FAMILY = 'ui-monospace,"Cascadia Mono","SF Mono",Menlo,Consolas,"DejaVu Sans Mono",monospace';
    const GR = 13.4, D = 84, TAU = Math.PI * 2;
    const STAR_Y = 21.1, STAR_AT = 9.6;

    // 6 tầng tán chồng lớp dày, tạo độ rủ và khối sâu cho cây
    const TIERS = [
        [2.8, 5.6, 8.2],
        [5.4, 5.2, 7.1],
        [8.2, 4.9, 6.0],
        [11.0, 4.5, 4.8],
        [13.8, 4.0, 3.6],
        [16.4, 3.8, 2.3]
    ];

    const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
    const app = window.XmasApp = window.XmasApp || {};
    const norm = (x, y, z) => { const l = Math.hypot(x, y, z) || 1; return [x / l, y / l, z / l]; };

    // Nguồn sáng chính (ánh trăng trên-trái-trước), phản xạ tuyết (dưới-phải), half-vector cho Blinn-Phong
    const [L1X, L1Y, L1Z] = norm(-0.52, 0.62, 0.58);
    const [L2X, L2Y, L2Z] = norm(0.55, -0.35, 0.35);
    const [H1X, H1Y, H1Z] = norm(L1X, L1Y, L1Z + 1);

    const coneR = ([y0, h, R], y) => R * (1 - (y - y0) / h);
    const envR = y => TIERS.reduce((m, t) => (y >= t[0] && y <= t[0] + t[1]) ? Math.max(m, coneR(t, y)) : m, 0.5);
    const linspace = (a, b, step) => {
        const n = Math.max(1, Math.round((b - a) / step));
        return Array.from({ length: n + 1 }, (_, i) => a + (b - a) * i / n);
    };
    function mulberry32(a) {
        return () => {
            a |= 0; a = a + 0x6D2B79F5 | 0; let t = Math.imul(a ^ a >>> 15, 1 | a);
            t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296;
        };
    }

    // Cache chuỗi màu RGB 15-bit (32x32x32) giúp giữ gom cụm fillText mà không cấp phát rác mỗi frame
    const COL_CACHE = new Array(32768);
    function rgbCol(r, g, b) {
        const rk = r >> 3, gk = g >> 3, bk = b >> 3;
        const key = (rk << 10) | (gk << 5) | bk;
        let c = COL_CACHE[key];
        if (!c) {
            c = COL_CACHE[key] = 'rgb(' + ((rk << 3) | (rk >> 2)) + ',' + ((gk << 3) | (gk >> 2)) + ',' + ((bk << 3) | (bk >> 2)) + ')';
        }
        return c;
    }

    // Thang ký tự 12 bậc (sắp xếp theo mật độ mực từ thưa -> đặc) cho chuyển sắc mịn
    const RAMPS = [
        '`.,:-~=+*#%@',   // 0: lá thông 1
        "'.:;!i+*%#&@",  // 1: lá thông 2
        '.,:-^~*oO#@',   // 2: lá thông 3
        '`.:;~=+x%&#',   // 3: lá thông 4
        ' .,:;!|lIHM#',  // 4: vỏ thân gỗ
        '.:-=+*oO0#@',   // 5: quả châu & bề mặt cong bóng
        '.:-=+xX#%@#',   // 6: hộp quà & ruy băng
        ' .,:;`\'*+o#',  // 7: tuyết & băng
    ];

    const LED_RGB = [
        [255, 62, 62],   // đỏ
        [255, 224, 78],  // vàng ấm
        [74, 240, 255],  // xanh băng
        [255, 84, 218],  // hồng neon
        [94, 255, 112],  // xanh lá sáng
        [78, 168, 255],  // xanh lam
        [255, 152, 62],  // cam ấm
        [255, 250, 240]  // trắng ấm
    ];
    const LED_HEX = ['#ff3e3e', '#ffe04e', '#4af0ff', '#ff54da', '#5eff70', '#4ea8ff', '#ff983e', '#fffaf0'];
    const LED_NORM = LED_RGB.map(([r, g, b]) => [r / 255, g / 255, b / 255]);
    const BALLS = [[235, 36, 46], [248, 195, 42], [48, 122, 248], [240, 56, 188], [248, 132, 38], [156, 68, 245], [230, 238, 255]];
    const SKY = ['#242d56', '#465694', '#899bd9', '#e2e9ff'];
    const AURORA_BANDS = [
        { y: .21, amp: .075, freq: 2, color: 'rgba(62,232,173,.18)' },
        { y: .30, amp: .060, freq: 2.8, color: 'rgba(73,133,255,.16)' },
        { y: .17, amp: .048, freq: 1.6, color: 'rgba(174,100,255,.13)' }
    ];

    // [cx, cz, rộng, cao, sâu, góc xoay, màu thân (0-5), màu nơ (0-5), y nền]
    const BOXES = [
        [-9.0, 3.5, 4.0, 2.9, 3.3, 0.40, [5, 0.3, 0.4], [5, 4.7, 1.0], 0],
        [-9.0, 3.5, 2.4, 1.8, 2.0, -0.50, [0.3, 3.8, 5], [5, 5, 5], 2.9],
        [8.2, 4.5, 3.6, 2.4, 3.6, -0.30, [0.8, 2.0, 5], [5, 4.8, 2.0], 0],
        [3.4, 9.4, 2.9, 2.0, 2.9, 0.70, [0.3, 3.9, 1.2], [5, 0.4, 0.4], 0],
        [-4.2, 9.4, 3.1, 2.1, 2.6, 0.20, [4.6, 0.4, 3.8], [5, 4.6, 0.6], 0],
        [10.2, -2.0, 2.9, 3.3, 2.9, 0.90, [5, 3.6, 0.4], [5, 0.3, 0.3], 0],
        [-9.2, -5.5, 3.6, 2.1, 3.6, -0.60, [4.8, 1.8, 0.4], [5, 5, 5], 0],
        [2.5, -9.6, 3.8, 2.4, 3.1, 0.30, [2.8, 0.4, 4.8], [5, 4.7, 0.8], 0],
        [6.8, 8.2, 2.2, 1.6, 2.2, 1.00, [0.4, 4.6, 3.0], [5, 0.4, 0.4], 0],
        [-1.5, -8.5, 2.0, 1.4, 2.0, -0.2, [4.8, 1.0, 2.8], [5, 5, 5], 0],
    ];

    const ASCII_FONT = {
        A:'0111010001100011111110001', C:'0111110000100001000001111',
        E:'1111110000111101000011111', H:'1000110001111111000110001',
        I:'1111100100001000010011111', M:'1000111011101011000110001',
        R:'1111010001111101010010010', S:'0111110000011100000111110',
        T:'1111100100001000010000100', Y:'1000101010001000010000100'
    };
    const ASCII_WIDE_LINES = ['MERRY CHRISTMAS'];
    const ASCII_TALL_LINES = ['MERRY', 'CHRISTMAS'];
    const TITLE_PALETTE = [[255, 76, 100], [91, 166, 255], [255, 220, 72], [255, 250, 235]];

    const atFol = (y, a) => 2.5 + (Math.max(y, 2.8) - 2.8) / 17.4 * 6.2 + (((a % TAU) + TAU) % TAU) / TAU * 0.3;

    // ---------------------------------------------------------------- đo safe-area & visual viewport
    let safeProbe = null;
    function readSafeInsets() {
        if (!safeProbe) {
            safeProbe = document.createElement('div');
            safeProbe.setAttribute('aria-hidden', 'true');
            safeProbe.style.cssText = 'position:fixed;top:0;left:0;width:0;height:0;visibility:hidden;pointer-events:none;padding:env(safe-area-inset-top,0px) env(safe-area-inset-right,0px) env(safe-area-inset-bottom,0px) env(safe-area-inset-left,0px);';
            document.body.appendChild(safeProbe);
        }
        const cs = getComputedStyle(safeProbe);
        return {
            top: parseFloat(cs.paddingTop) || 0,
            right: parseFloat(cs.paddingRight) || 0,
            bottom: parseFloat(cs.paddingBottom) || 0,
            left: parseFloat(cs.paddingLeft) || 0
        };
    }

    function syncVisualViewport() {
        const vp = window.visualViewport;
        const h = vp ? Math.round(vp.height) : document.documentElement.clientHeight;
        if (h > 0) document.documentElement.style.setProperty('--vvh', h + 'px');
    }
    syncVisualViewport();

    let audioBarMeasuredH = 64;
    function syncAudioBarHeight() {
        const bar = document.getElementById('audio-player-bar');
        if (bar && bar.offsetHeight > 0) {
            audioBarMeasuredH = bar.offsetHeight;
            document.documentElement.style.setProperty('--audio-bar-h', audioBarMeasuredH + 'px');
        }
    }

    // ---------------------------------------------------------------- layout (lưới HD + safe-zone đồng bộ)
    let fs, cw, chh, ASPECT, cols, rows, offx, dpr, viewportW, viewportH, scene, CH, CO, ZB;

    function computeSafeMetrics(vw, vh, W, H, rowH, insets) {
        const isMobileLandscape = vw > vh && vh <= 560;
        const isMobilePortrait = !isMobileLandscape && vw <= 600;
        const isTablet = !isMobileLandscape && !isMobilePortrait && vw <= 1023;
        const isDesktop = !isMobileLandscape && !isMobilePortrait && !isTablet;

        const useTwoLines = isMobilePortrait || W < 91;
        const lines = useTwoLines ? ASCII_TALL_LINES : ASCII_WIDE_LINES;
        let maxWidth = 0;
        for (let l = 0; l < lines.length; l++) maxWidth = Math.max(maxWidth, lines[l].length * 6 - 1);
        const scale = Math.min(1, (W - 4) / maxWidth);
        const cell = Math.max(1, Math.floor(scale));
        const lineH = 5 * cell + cell;
        const asciiHeightRows = lines.length * lineH - cell;

        const topSafePx = isMobileLandscape
            ? Math.max(6, insets.top + 4)
            : isMobilePortrait
                ? Math.max(10, insets.top + 8)
                : isTablet
                    ? Math.max(14, insets.top + 10)
                    : Math.max(16, insets.top + 12);

        const asciiTop = Math.max(1, Math.ceil(topSafePx / rowH));
        const asciiBottomRow = asciiTop + asciiHeightRows;
        const asciiBottomPx = Math.round(asciiBottomRow * rowH);
        document.documentElement.style.setProperty('--ascii-bottom', asciiBottomPx + 'px');

        const starGapRows = isDesktop
            ? Math.max(5, Math.round(H * 0.055))
            : isTablet
                ? Math.max(4, Math.round(H * 0.045))
                : isMobilePortrait
                    ? Math.max(3, Math.round(H * 0.025))
                    : Math.max(2, Math.round(H * 0.03));

        const topReserveRows = asciiBottomRow + starGapRows;

        let bottomReservePx;
        if (isMobilePortrait) {
            const audioBottom = Math.max(12, insets.bottom + 8);
            const barH = Math.max(58, audioBarMeasuredH);
            const greetingH = Math.min(vh * 0.24, 192);
            bottomReservePx = audioBottom + barH + 10 + greetingH + 6;
        } else if (isTablet) {
            const isTabletPortrait = vh > vw;
            const tabletBottom = Math.max(18, insets.bottom + 12);
            bottomReservePx = isTabletPortrait
                ? tabletBottom + Math.min(vh * 0.22, 204) + 10
                : tabletBottom + 36;
        } else if (isMobileLandscape) {
            bottomReservePx = Math.max(10, insets.bottom + 6);
        } else {
            bottomReservePx = Math.max(22, insets.bottom + 18);
        }

        const bottomReserveRows = Math.max(2, Math.ceil(bottomReservePx / rowH));
        const fitDivisor = isDesktop ? 30.2 : isMobileLandscape ? 29.0 : 29.4;

        return {
            isMobileLandscape,
            isMobilePortrait,
            isTablet,
            isDesktop,
            topReserveRows,
            bottomReserveRows,
            fitDivisor,
            ascii: {
                lines,
                maxWidth,
                cell,
                lineH,
                top: asciiTop,
                bottomRow: asciiBottomRow,
                bottomPx: asciiBottomPx
            }
        };
    }

    function layout() {
        syncVisualViewport();
        syncAudioBarHeight();
        const viewport = window.visualViewport;
        const vw = Math.max(1, Math.round(viewport ? viewport.width : document.documentElement.clientWidth));
        const vh = Math.max(1, Math.round(viewport ? viewport.height : document.documentElement.clientHeight));
        viewportW = vw; viewportH = vh;
        dpr = Math.min(window.devicePixelRatio || 1, 2);
        cv.width = Math.round(vw * dpr);
        cv.height = Math.round(vh * dpr);
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

        // Chữ gọn & giãn dòng chặt -> tăng mạnh chi tiết cả chiều dọc lẫn chiều ngang
        fs = Math.max(5, Math.min(13.5, vh / 118, vw / 72));
        ctx.font = fs + 'px ' + FAMILY;
        ctx.textBaseline = 'top';
        cw = ctx.measureText('M').width;
        chh = fs * 1.04;
        ASPECT = chh / cw;
        cols = Math.max(1, Math.floor(vw / cw));
        rows = Math.max(1, Math.floor(vh / chh));
        offx = (vw - cols * cw) / 2;

        const insets = readSafeInsets();
        const metrics = computeSafeMetrics(vw, vh, cols, rows, chh, insets);
        scene = build(cols, rows, metrics);
        CH = new Array(cols * rows);
        CO = new Array(cols * rows);
        ZB = new Float32Array(cols * rows);
    }

    // ---------------------------------------------------------------- dựng cảnh chi tiết cao
    function build(W, H, metrics) {
        const rand = mulberry32(11);
        const R = (a, b) => a + rand() * (b - a);
        const pick = s => s[Math.floor(rand() * s.length)];

        const usableRows = Math.max(18, H - metrics.topReserveRows - metrics.bottomReserveRows);
        const fitY = Math.max(0.3, usableRows / metrics.fitDivisor);
        const fitX = Math.max(0.3, (W / 2 - 3) / (GR * ASPECT * 1.15));
        const S = Math.min(fitY, 4.4);
        const horizontalScale = Math.min(1, fitX / S);
        const oy = Math.round(H - metrics.bottomReserveRows - 4.45 * S);
        const sc = {
            W, H, S, horizontalScale,
            cx: W / 2,
            oy,
            srows: H - 2,
            ascii: metrics.ascii,
            strand: [], snow: [], sky: []
        };

        const raw = [];
        // kind: 0 = chiếu sáng PBR-lite đầy đủ, 1 = tự phát sáng/cố định
        const add = (x, y, z, nx, ny, nz, rgb, ao, spec, shine, rim, wrap, rampId, kind, bias, at, fixedCh) =>
            raw.push({ x, y, z, nx, ny, nz, r: rgb[0], g: rgb[1], b: rgb[2], ao, spec, shine, rim, wrap, rampId, kind, bias, at, fixedCh: fixedCh || '' });

        // 1. NỀN TUYẾT CÓ BÓNG ĐỔ (AO dưới tán cây & hộp quà) + LẤP LÁNH MICRO-SPECULAR
        {
            const ring = Math.max(0.18, 0.58 / S), arc = Math.max(0.14, 0.44 / (S * ASPECT * 0.65));
            for (let r = 0.5; r <= GR; r += ring) {
                const n = Math.max(10, Math.floor(TAU * r / arc)), off = R(0, TAU);
                for (let k = 0; k < n; k++) {
                    if (rand() < 0.36) continue;
                    const a = off + TAU * k / n;
                    const gx = r * Math.cos(a), gz = r * Math.sin(a);

                    // Bóng đổ mềm dưới tán cây
                    let ao = r < 8.6 ? 0.26 + 0.74 * Math.pow(r / 8.6, 1.75) : 1.0;
                    // Bóng đổ quanh các hộp quà
                    for (let bi = 0; bi < BOXES.length; bi++) {
                        const [bx, bz, bw, , bd, yaw, , , y0] = BOXES[bi];
                        if (y0 > 0) continue;
                        const dx = gx - bx, dz = gz - bz;
                        if (dx * dx + dz * dz > 16) continue;
                        const cy = Math.cos(yaw), sy = Math.sin(yaw);
                        const lx = Math.abs(dx * cy - dz * sy), lz = Math.abs(dx * sy + dz * cy);
                        const ex = Math.max(0, lx - bw * 0.52), ez = Math.max(0, lz - bd * 0.52);
                        const dist = Math.hypot(ex, ez);
                        if (dist < 1.1) ao = Math.min(ao, 0.22 + 0.78 * (dist / 1.1));
                    }

                    // Mép ngoài phai nhẹ vào đêm
                    const edgeFade = r > GR - 2.2 ? 1 - (r - (GR - 2.2)) / 2.6 * 0.45 : 1;
                    const sparkle = rand() < 0.085;
                    const [nx, ny, nz] = sparkle ? norm(R(-0.4, 0.4), 1, R(-0.4, 0.4)) : [0, 1, 0];
                    add(
                        gx, 0, gz, nx, ny, nz,
                        [Math.round(218 * edgeFade), Math.round(228 * edgeFade), Math.round(252 * edgeFade)],
                        ao, sparkle ? 1.1 : 0.14, sparkle ? 3 : 1, 0.05, 0.1, 7, 0, -0.5, r / GR
                    );
                }
            }
            // Viền tuyết ngoài cùng
            const n = Math.floor(TAU * GR / arc);
            for (let k = 0; k < n; k++) {
                const a = TAU * k / n;
                add(GR * Math.cos(a), 0, GR * Math.sin(a), 0, 1, 0, [110, 165, 220], 0.9, 0, 0, 0, 0, 7, 1, -0.4, 1, pick('~~-'));
            }
        }

        // 2. THÂN CÂY GỖ XÙ XÌ (có rãnh vỏ & bóng tối dưới tán)
        {
            const dy = Math.max(0.08, 0.24 / S), da = Math.max(0.08, 0.30 / S);
            const n = Math.max(14, Math.floor(TAU * 1.28 / da));
            for (const y of linspace(0, 3.6, dy)) {
                const taper = 1.28 - y * 0.04;
                const trunkAO = 0.45 + 0.55 * Math.max(0, 1 - y / 4.2);
                for (let k = 0; k < n; k++) {
                    const a = TAU * k / n;
                    const groove = Math.sin(a * 7 + y * 2.1) + 0.45 * Math.cos(a * 13 - y * 3.5);
                    const rad = taper * (1 + 0.055 * groove);
                    const dGroove = 7 * Math.cos(a * 7 + y * 2.1) - 5.85 * Math.sin(a * 13 - y * 3.5);
                    const ca = Math.cos(a), sa = Math.sin(a);
                    const [nx, ny, nz] = norm(ca + sa * dGroove * 0.045, 0.06, sa - ca * dGroove * 0.045);
                    const barkShade = 0.88 + 0.18 * groove;
                    add(
                        rad * ca, y, rad * sa, nx, ny, nz,
                        [Math.min(255, 138 * barkShade), Math.min(255, 86 * barkShade), Math.min(255, 48 * barkShade)],
                        trunkAO * (0.78 + 0.22 * (groove * 0.5 + 0.5)), 0.06, 1, 0.18, 0.05, 4, 0, 0, 1.85 + y / 3.6 * 0.7
                    );
                }
            }
        }

        // 3. LÁ THÔNG 6 TẦNG CHI TIẾT CAO (nhiều nhánh, độ rủ, pháp tuyến gờ cành, tuyết đọng mặt trên)
        TIERS.forEach((tier, ti) => {
            const [y0, h, Rb] = tier;
            const dy = Math.max(0.10, 0.44 / S);
            const da = Math.max(0.10, 0.64 / (S * ASPECT));
            const phase = ti * 1.15;

            for (let y = y0; y <= y0 + h + 1e-6; y += dy) {
                const t = (y - y0) / h;
                const r0 = Rb * (1 - t);
                if (r0 < 0.15) {
                    add(0, y, 0, 0, 1, 0, [115, 242, 108], 1.0, 0.22, 1, 0.4, 0.25, 0, 0, 0, atFol(y, 0));
                    continue;
                }
                const n = Math.max(12, Math.floor(TAU * r0 / da));
                const off = R(0, TAU);
                const amp = 0.16 * (1 - t) + 0.035;

                for (let k = 0; k < n; k++) {
                    const a = off + TAU * k / n;
                    const ca = Math.cos(a), sa = Math.sin(a);

                    const lobe = amp * Math.cos(8 * a + phase)
                               + amp * 0.46 * Math.cos(15 * a - phase * 1.3)
                               + amp * 0.20 * Math.cos(23 * a + phase * 0.7);
                    const dLobe = -8 * amp * Math.sin(8 * a + phase)
                                - 15 * amp * 0.46 * Math.sin(15 * a - phase * 1.3);
                    const ridge = Math.sin(y * 6.4 + a * 3.8 + phase);

                    const radialJitter = R(-0.14, 0.12);
                    const r = r0 * (1 + lobe) + radialJitter + 0.08 * ridge;
                    const droop = (1 - t) * (0.28 + 0.35 * Math.max(0, lobe / (amp || 1))) * (r / (Rb || 1));
                    const py = y - droop;

                    const tangTilt = Math.max(-0.65, Math.min(0.65, dLobe * 0.42));
                    const [nx, ny, nz] = norm(
                        ca + sa * tangTilt + R(-0.18, 0.18),
                        (Rb / h) * 0.85 + 0.42 * ridge + 0.18 * (lobe / (amp || 1)) + R(-0.12, 0.12),
                        sa - ca * tangTilt + R(-0.18, 0.18)
                    );

                    let ao = 0.76 + 0.24 * (lobe / (amp * 1.66 || 1));
                    if (ti < TIERS.length - 1 && t > 0.56) {
                        ao *= 1 - ((t - 0.56) / 0.44) * 0.62;
                    }
                    if (radialJitter < -0.04) ao *= 0.78;
                    ao = Math.max(0.24, Math.min(1.0, ao));

                    const isSnowTip = (ny > 0.52 && lobe > amp * 0.18 && (ti === TIERS.length - 1 || t < 0.62) && rand() < 0.11);
                    let rgb, spec = 0.18, shine = 1, rim = 0.34, rampId = Math.floor(rand() * 4);
                    if (isSnowTip) {
                        rgb = [232, 240, 255];
                        spec = 0.45; shine = 2; rim = 0.45; rampId = 7;
                    } else if (lobe > amp * 0.52 || ridge > 0.58) {
                        rgb = [106, 238, 102];
                        spec = 0.24; rim = 0.44;
                    } else if (lobe < -amp * 0.32 || ridge < -0.45) {
                        rgb = [26, 148, 70];
                        spec = 0.10; rim = 0.20;
                    } else {
                        rgb = [46, 206, 78];
                    }

                    add(r * ca, py, r * sa, nx, ny, nz, rgb, ao, spec, shine, rim, 0.26, rampId, 0, 0, atFol(y, a));
                }
            }

            // Cột băng trong suốt rủ dưới mép tầng
            const nI = Math.floor(TAU * Rb / (0.48 / S) * 0.36);
            for (let k = 0; k < nI; k++) {
                const a = R(0, TAU), r = Rb * (1 + 0.16 * Math.cos(8 * a + phase)), len = R(0.32, 1.15);
                const ca = Math.cos(a), sa = Math.sin(a);
                for (let y = y0 - 0.12; y > y0 - len; y -= Math.max(0.08, 0.22 / S)) {
                    add(r * ca, y, r * sa, ca, 0.2, sa, [196, 234, 255], 0.95, 0.85, 3, 0.55, 0.15, 7, 0, 0.22, atFol(y0, a) + 0.4);
                }
            }
        });

        // 4. DÂY KIM TUYẾN VÀNG XOẮN 6 VÒNG (có ánh kim specular)
        {
            const step = Math.max(0.0022, 0.0052 / Math.max(1, S * 0.8));
            let i = 0;
            for (let s = 0; s <= 1; s += step, i++) {
                const y = 3.2 + s * 15.6, r = envR(y) + 0.24, a = -s * 6 * TAU;
                const ca = Math.cos(a), sa = Math.sin(a);
                add(r * ca, y, r * sa, ca, 0.35, sa, [248, 214, 118], 0.95, 0.9, 3, 0.35, 0.2, 5, 0, 0.5, atFol(y, a) + 0.5);
            }
        }

        // Hình cầu bóng cao cấp (dùng cho quả châu & tâm nơ)
        const sphere = (x, y, z, rad, rgb, m, at, spec, shine) => {
            for (let i = 0; i < m; i++) {
                const yv = 1 - 2 * (i + 0.5) / m, rr = Math.sqrt(Math.max(0, 1 - yv * yv)), phi = i * 2.399963;
                const nx = rr * Math.cos(phi), nz = rr * Math.sin(phi);
                add(x + rad * nx, y + rad * yv, z + rad * nz, nx, yv, nz, rgb, 0.88, spec, shine, 0.52, 0.06, 5, 0, 0.15, at);
            }
        };

        // 5. HỘP QUÀ 3D (chất liệu giấy mịn + ruy băng satin bóng)
        {
            const st = Math.max(0.09, 0.34 / S);
            BOXES.forEach(([cx, cz, w, h, d, yaw, body, rib, y0], bi) => {
                const brgb = body.map(v => Math.round(v * 51));
                const rrgb = rib.map(v => Math.round(v * 51));
                const cy = Math.cos(yaw), sy = Math.sin(yaw), hw = w / 2, hd = d / 2, rw = 0.24, t0 = 0.95 + bi * 0.15 + (y0 ? 0.5 : 0);
                const put = (lx, ly, lz, nx, ny, nz, ribbon) => {
                    const baseAO = 0.68 + 0.32 * Math.min(1, ly / (h * 0.6 + 0.01));
                    add(
                        cx + lx * cy + lz * sy, y0 + ly, cz - lx * sy + lz * cy,
                        nx * cy + nz * sy, ny, -nx * sy + nz * cy,
                        ribbon ? rrgb : brgb, baseAO, ribbon ? 0.72 : 0.22, ribbon ? 3 : 2, ribbon ? 0.42 : 0.22, 0.04, 6, 0, 0, t0 + (ly / h) * 0.3
                    );
                };
                for (const lx of linspace(-hw, hw, st)) for (const lz of linspace(-hd, hd, st))
                    put(lx, h, lz, 0, 1, 0, Math.abs(lx) < rw || Math.abs(lz) < rw);
                for (const ly of linspace(0, h, st)) {
                    for (const lx of linspace(-hw, hw, st)) { const rb = Math.abs(lx) < rw; put(lx, ly, hd, 0, 0, 1, rb); put(lx, ly, -hd, 0, 0, -1, rb); }
                    for (const lz of linspace(-hd, hd, st)) { const rb = Math.abs(lz) < rw; put(hw, ly, lz, 1, 0, 0, rb); put(-hw, ly, lz, -1, 0, 0, rb); }
                }
                const m = Math.max(12, Math.floor(TAU * 0.44 / Math.max(0.08, 0.24 / S)));
                for (const sg of [-1, 1]) for (let i = 0; i < m; i++) {
                    const t = TAU * i / m;
                    for (const lz of [-0.12, 0, 0.12]) put(sg * 0.52 + 0.44 * Math.cos(t), h + 0.42 + 0.44 * Math.sin(t), lz, Math.cos(t), Math.sin(t), 0, true);
                }
                sphere(cx, y0 + h + 0.32, cz, 0.32, rrgb, Math.max(12, Math.floor(14 * S) + 8), t0 + 0.4, 0.85, 3);
            });
        }

        // 6. QUẢ CHÂU THỦY TINH BÓNG LOÁNG (high specular + Fresnel rim)
        for (let b = 0, nb = Math.floor(32 + 12 * S); b < nb; b++) {
            const tier = pick(TIERS), [y0, h, Rb] = tier;
            const y = y0 + R(0.14, 0.78) * h, a = R(0, TAU), r = coneR(tier, y);
            const [nx, ny, nz] = norm(Math.cos(a), Rb / h, Math.sin(a));
            sphere(r * Math.cos(a) + nx * 0.44, y + ny * 0.35, r * Math.sin(a) + nz * 0.44, 0.45,
                pick(BALLS), Math.min(72, Math.floor(18 * S) + 18), atFol(y, a) + 0.65, 1.25, 3);
        }

        // 7. DẢI ĐÈN LED XOẮN 11 VÒNG
        const bulbs = [];
        {
            const turns = 11, ya = 3.0, yb = 19.6, wire = Math.max(0.06, 0.16 / S), every = Math.max(2, Math.round(0.84 / wire));
            let s = 0, w = 0, bulb = -1;
            while (s <= 1) {
                const y = ya + (yb - ya) * s, r = envR(y) + 0.44, a = s * turns * TAU, isB = w % every === 0;
                const bx = r * Math.cos(a), bz = r * Math.sin(a), at = atFol(y, a) + 0.35;
                if (isB) { bulb++; bulbs.push({ x: bx, y, z: bz, bi: bulb, at }); }
                sc.strand.push({ x: bx, y, z: bz, bi: bulb, isB, at });
                s += wire / Math.hypot(yb - ya, r * turns * TAU);
                w++;
            }
            sc.nBulbs = bulb + 1;
            sc.bulbAt = new Float32Array(sc.nBulbs);
            for (const b of bulbs) sc.bulbAt[b.bi] = b.at;
            sc.on = new Float32Array(sc.nBulbs);
            sc.onTarget = new Float32Array(sc.nBulbs);
            sc.bcolIdx = new Uint8Array(sc.nBulbs);
        }

        // ĐÓNG GÓI DỮ LIỆU ĐIỂM SANG SoA + TÍNH TRƯỚC ÁNH SÁNG ĐỘNG (LED & NGÔI SAO)
        const n = raw.length;
        const P = {
            n,
            x: new Float32Array(n), y: new Float32Array(n), z: new Float32Array(n),
            nx: new Float32Array(n), ny: new Float32Array(n), nz: new Float32Array(n),
            r: new Uint8Array(n), g: new Uint8Array(n), b: new Uint8Array(n),
            ao: new Float32Array(n), spec: new Float32Array(n), shine: new Uint8Array(n),
            rim: new Float32Array(n), wrap: new Float32Array(n), rampId: new Uint8Array(n),
            kind: new Uint8Array(n), bias: new Float32Array(n), at: new Float32Array(n),
            nearB: new Int16Array(n), nearW: new Float32Array(n), starW: new Float32Array(n),
            fixedCh: new Array(n)
        };

        const yBucketSize = 0.5;
        const yBuckets = [];
        for (let j = 0; j < bulbs.length; j++) {
            const key = Math.floor(bulbs[j].y / yBucketSize);
            (yBuckets[key] || (yBuckets[key] = [])).push(bulbs[j]);
        }
        for (let i = 0; i < n; i++) {
            const p = raw[i];
            P.x[i] = p.x; P.y[i] = p.y; P.z[i] = p.z;
            P.nx[i] = p.nx; P.ny[i] = p.ny; P.nz[i] = p.nz;
            P.r[i] = p.r; P.g[i] = p.g; P.b[i] = p.b;
            P.ao[i] = p.ao; P.spec[i] = p.spec; P.shine[i] = p.shine;
            P.rim[i] = p.rim; P.wrap[i] = p.wrap; P.rampId[i] = p.rampId;
            P.kind[i] = p.kind; P.bias[i] = p.bias; P.at[i] = p.at;
            P.fixedCh[i] = p.fixedCh;

            // Ánh sáng vàng từ ngôi sao đỉnh hắt xuống các tầng trên
            const sdx = -p.x, sdy = STAR_Y - p.y, sdz = -p.z;
            const sd2 = sdx * sdx + sdy * sdy + sdz * sdz;
            if (p.kind === 0 && sd2 < 92 && sd2 > 0.01) {
                const dotS = (sdx * p.nx + sdy * p.ny + sdz * p.nz) / Math.sqrt(sd2);
                if (dotS > -0.18) {
                    P.starW[i] = Math.min(1.25, ((dotS + 0.18) / 1.18) * (10.5 / (2.8 + sd2)));
                }
            }

            // Tìm bóng LED gần nhất trong bán kính 2.5 đơn vị để tạo ánh sáng hắt cục bộ
            let bestB = -1, bestD2 = 6.25;
            if (p.kind === 0 && p.y >= 1.6) {
                const baseBucket = Math.floor(p.y / yBucketSize);
                for (let by = baseBucket - 5; by <= baseBucket + 5; by++) {
                    const bucket = yBuckets[by];
                    if (!bucket) continue;
                    for (let j = 0; j < bucket.length; j++) {
                        const b = bucket[j], dyb = p.y - b.y;
                        if (dyb > 2.5 || dyb < -2.5) continue;
                        const dxb = p.x - b.x, dzb = p.z - b.z;
                        const d2 = dxb * dxb + dyb * dyb + dzb * dzb;
                        if (d2 < bestD2) { bestD2 = d2; bestB = b.bi; }
                    }
                }
            }
            P.nearB[i] = bestB;
            P.nearW[i] = bestB >= 0 ? (0.92 / (1 + 1.15 * bestD2)) : 0;
        }
        sc.P = P;

        // Tia của ngôi sao 3D
        const r2 = Math.SQRT1_2;
        sc.sdirs = [[1, 0, 0, 1.55], [-1, 0, 0, 1.55], [0, 1, 0, 2.1], [0, -1, 0, 1.25], [0, 0, 1, 1.25], [0, 0, -1, 1.25]];
        for (const a of [-1, 1]) for (const b of [-1, 1]) {
            sc.sdirs.push([a * r2, b * r2, 0, 1.05]);
            sc.sdirs.push([0, b * r2, a * r2, 1.05]);
            sc.sdirs.push([a * r2, 0, b * r2, 0.85]);
        }

        // Tuyết rơi đa tầng chiều sâu (tỉ lệ theo độ phân giải lưới)
        const snowScale = Math.max(0.85, sc.srows / 70);
        for (let i = 0, ns = Math.max(90, Math.floor(W * H / 38)); i < ns; i++) {
            const depth = rand();
            const vy = (0.12 + depth * 0.58) * snowScale;
            sc.snow.push({
                x: R(0, W), y: R(0, sc.srows), vy, depth, ph: R(0, TAU),
                g: depth > 0.78 ? pick('*o+@') : depth > 0.42 ? pick('+x*') : pick('.,`')
            });
        }
        // Sao trời lấp lánh
        for (let i = 0, ns = Math.floor(W * sc.srows / 120); i < ns; i++)
            sc.sky.push({ i: Math.floor(R(0, sc.srows)) * W + Math.floor(R(0, W)), ph: R(0, TAU), g: pick('.+*.') });
        sc.nearSnowIndex = new Int32Array(sc.snow.length);
        sc.nearSnowGlyph = new Array(sc.snow.length);

        return sc;
    }

    // ---------------------------------------------------------------- vẽ 1 khung hình
    let pitch = 0.28, zoom = 1.0, zoomTarget = 1, manualLedMode = -1, sceneStarted = false;
    let snowEnabled = true, showFireworks = true, paletteIndex = 0;
    const PALETTES = [[1, 1, 1], [1.05, .84, .72], [1.1, .87, .58], [.76, .95, 1.12]];
    const tintCurrent = [1, 1, 1], tintTarget = [1, 1, 1];
    const LED_MODES = ['Tự động', 'Sóng đuổi', 'Cầu vồng', 'Lấp lánh', 'Vàng ấm', 'Theo nhạc'];
    const HALO_DX = [-1, 1, 0, 0], HALO_DY = [0, 0, -1, 1];
    let audioPulse = .12;
    let audioActions = null, audioFrameUpdate = () => {};

    function render(t, ang, dtf) {
        const { W, H, S, horizontalScale, cx, oy, srows, P, strand, nBulbs, bulbAt, on, bcolIdx, sdirs, snow, sky } = scene;
        const introDolly = reduced ? 1 : t < 3 ? .78 + .22 * (t / 3) : 1;
        const Sz = S * zoom * introDolly, k = ASPECT * Sz * horizontalScale;
        const c = Math.cos(ang), s = Math.sin(ang);
        const CP = Math.cos(pitch), SP = Math.sin(pitch);
        const f = Math.floor(t * 24);
        for (let i = 0; i < 3; i++) tintCurrent[i] += (tintTarget[i] - tintCurrent[i]) * Math.min(1, dtf * .06);

        CH.fill(' '); CO.fill(null); ZB.fill(-1e9);

        // 1. Cập nhật trạng thái LED trước để dùng chiếu sáng hắt lên lá thông
        const mode = manualLedMode >= 0 ? manualLedMode : (Math.floor(t / 8) % 4);
        for (let b = 0; b < nBulbs; b++) {
            let target = 0;
            if (mode === 0) {
                target = (((b - f * 0.45) % 18) + 18) % 18 < 7 ? 1 : 0;
                bcolIdx[b] = (Math.floor(b / 6) + Math.floor(f / 36)) % LED_RGB.length;
            } else if (mode === 1) {
                target = 1;
                bcolIdx[b] = (((Math.floor(b / 2 - f / 5)) % LED_RGB.length) + LED_RGB.length) % LED_RGB.length;
            } else if (mode === 2) {
                target = (b * 7 + Math.floor(f / 6)) % 4 < 2 ? 1 : 0;
                bcolIdx[b] = (b * 3 + Math.floor(f / 24)) % LED_RGB.length;
            } else if (mode === 3) {
                target = .78 + .2 * Math.sin(t * 2.1 + b * .39);
                bcolIdx[b] = 1;
            } else {
                target = audioPulse;
                bcolIdx[b] = (Math.floor(b / 4) + Math.floor(audioPulse * 3)) % LED_RGB.length;
            }
            on[b] += (target - on[b]) * (1 - Math.exp(-Math.max(.01, dtf / 24) * 8));
        }

        const starGlow = t >= STAR_AT ? Math.min(1, (t - STAR_AT) / 0.9) * (0.86 + 0.14 * Math.sin(t * 7.5)) : 0;

        // 2. Render toàn bộ điểm 3D (cây, quà, tuyết nền, quả châu, kim tuyến)
        const {
            n, x: PX, y: PY, z: PZ, nx: NX, ny: NY, nz: NZ,
            r: PR, g: PG, b: PB, ao: AO, spec: SPEC, shine: SHINE,
            rim: RIM, wrap: WRAP, rampId: RAMP, kind: KIND, bias: BIAS,
            at: AT, nearB: NEARB, nearW: NEARW, starW: STARW, fixedCh: FCH
        } = P;

        for (let q = 0; q < n; q++) {
            const atq = AT[q];
            if (t < atq) continue;

            const px = PX[q], py = PY[q], pz = PZ[q];
            const rz = -px * s + pz * c;
            const rzz = py * SP + rz * CP;
            const pp = D / (D - rzz);
            const sx = (cx + (px * c + pz * s) * k * pp + 0.5) | 0;
            if (sx < 0 || sx >= W) continue;
            const sy = (oy - (py * CP - rz * SP) * Sz * pp + 0.5) | 0;
            if (sy < 0 || sy >= srows) continue;

            const i = sy * W + sx;
            const zz = rzz + BIAS[q];
            if (zz <= ZB[i]) continue;

            if (KIND[q] === 1) {
                ZB[i] = zz;
                CH[i] = t - atq < 0.25 ? '*' : FCH[q];
                CO[i] = t - atq < 0.25 ? '#f2fff3' : rgbCol(PR[q], PG[q], PB[q]);
                continue;
            }

            // Xoay pháp tuyến sang không gian camera & loại mặt quay lưng
            const onx = NX[q], ony = NY[q], onz = NZ[q];
            const nrz = -onx * s + onz * c;
            const nzz = ony * SP + nrz * CP;
            if (nzz < -0.18) continue;

            const nrx = onx * c + onz * s;
            const nry = ony * CP - nrz * SP;

            // Wrap diffuse (ánh trăng chính) + phản xạ tuyết từ dưới lên
            const w = WRAP[q];
            let d1 = (nrx * L1X + nry * L1Y + nzz * L1Z + w) / (1 + w);
            if (d1 < 0) d1 = 0;
            let d2 = nrx * L2X + nry * L2Y + nzz * L2Z;
            if (d2 < 0) d2 = 0;

            // Hemisphere Ambient (bầu trời đêm xanh lạnh -> nền tối sâu) * AO
            const hMix = 0.5 + 0.5 * ony;
            const aof = AO[q];
            let lr = ((14 + 34 * hMix) * aof + 232 * d1 + 28 * d2) * 0.00392157;
            let lg = ((24 + 52 * hMix) * aof + 242 * d1 + 44 * d2) * 0.00392157;
            let lb = ((54 + 82 * hMix) * aof + 255 * d1 + 68 * d2) * 0.00392157;

            // Ánh vàng hắt xuống từ ngôi sao đỉnh cây
            const sw = STARW[q];
            if (sw > 0 && starGlow > 0) {
                const sg = sw * starGlow;
                lr += sg * 1.15; lg += sg * 0.90; lb += sg * 0.40;
            }

            // Ánh màu động hắt ra từ bóng LED gần nhất đang bật
            const nb = NEARB[q];
            if (nb >= 0 && on[nb] > .04 && t >= bulbAt[nb]) {
                const nw = NEARW[q] * on[nb];
                const ln = LED_NORM[bcolIdx[nb]];
                lr += ln[0] * nw; lg += ln[1] * nw; lb += ln[2] * nw;
            }

            let cr = PR[q] * lr;
            let cg = PG[q] * lg;
            let cb = PB[q] * lb;

            // Phản xạ gương Blinn-Phong (không dùng Math.pow để chạy siêu nhanh)
            const spStr = SPEC[q];
            if (spStr > 0) {
                const sd = nrx * H1X + nry * H1Y + nzz * H1Z;
                if (sd > 0) {
                    const s2 = sd * sd;
                    let sp;
                    const sh = SHINE[q];
                    if (sh === 1) sp = s2 * s2;
                    else if (sh === 2) { const s4 = s2 * s2; sp = s4 * s4 * s2; }
                    else { const s4 = s2 * s2; const s8 = s4 * s4; sp = s8 * s8 * s8; }
                    const sv = sp * spStr * 245;
                    cr += sv * 0.94; cg += sv * 0.97; cb += sv;
                }
            }

            // Viền sáng Fresnel ánh trăng tách khối 3D
            const rStr = RIM[q];
            if (rStr > 0) {
                const f1 = 1 - (nzz > 0 ? nzz : 0);
                let rimDir = nry * 0.7 - nrx * 0.45 + 0.25;
                if (rimDir < 0) rimDir = 0;
                const rv = f1 * f1 * f1 * rStr * (0.32 + 0.68 * rimDir) * 185;
                cr += rv * 0.66; cg += rv * 0.84; cb += rv;
            }

            // Sương mù chiều sâu (Z-fog): phần sau cây chìm nhẹ vào màu đêm để mặt trước nổi khối
            if (rzz < 2.5) {
                let fog = (2.5 - rzz) * 0.022;
                if (fog > 0.42) fog = 0.42;
                const inv = 1 - fog;
                cr = cr * inv + 10 * fog;
                cg = cg * inv + 19 * fog;
                cb = cb * inv + 52 * fog;
            }

            cr *= tintCurrent[0]; cg *= tintCurrent[1]; cb *= tintCurrent[2];
            if (cr > 255) cr = 255; else if (cr < 0) cr = 0;
            if (cg > 255) cg = 255; else if (cg < 0) cg = 0;
            if (cb > 255) cb = 255; else if (cb < 0) cb = 0;

            ZB[i] = zz;
            if (t - atq < 0.26) {
                CH[i] = '*'; CO[i] = '#f2fff3';
            } else {
                const maxC = cr > cg ? (cr > cb ? cr : cb) : (cg > cb ? cg : cb);
                const lum = cr * 0.299 + cg * 0.587 + cb * 0.114;
                const val = (maxC * 0.56 + lum * 0.44) * 0.00392157;
                const rStrCh = RAMPS[RAMP[q]];
                let idx = (val * rStrCh.length) | 0;
                if (idx >= rStrCh.length) idx = rStrCh.length - 1;
                CH[i] = rStrCh[idx];
                CO[i] = rgbCol(cr | 0, cg | 0, cb | 0);
            }
        }

        // 3. Dải đèn LED + quầng sáng mềm
        for (let idx = 0; idx < strand.length; idx++) {
            const e = strand[idx];
            if (t < e.at) continue;
            const rz = -e.x * s + e.z * c, rzz = e.y * SP + rz * CP, pp = D / (D - rzz);
            const sx = (cx + (e.x * c + e.z * s) * k * pp + 0.5) | 0;
            const sy = (oy - (e.y * CP - rz * SP) * Sz * pp + 0.5) | 0;
            if (sx < 0 || sx >= W || sy < 0 || sy >= srows) continue;
            const i = sy * W + sx, zz = rzz + (e.isB ? 1.25 : 0.92);
            if (zz <= ZB[i]) continue;

            const lit = on[e.bi], col = LED_HEX[bcolIdx[e.bi]], fresh = t - e.at < 0.28;
            ZB[i] = zz;
            if (e.isB) {
                CH[i] = lit || fresh ? '@' : '.';
                CO[i] = fresh ? '#ffffff' : lit ? col : '#2e354d';
                if (lit && Sz >= 1.2) {
                    const rgb = LED_RGB[bcolIdx[e.bi]];
                    const halo = rgbCol((rgb[0] * on[e.bi] * 0.72) | 0, (rgb[1] * on[e.bi] * 0.72) | 0, (rgb[2] * on[e.bi] * 0.72) | 0);
                    for (let h = 0; h < 4; h++) {
                        const tx = sx + HALO_DX[h], ty = sy + HALO_DY[h];
                        if (tx >= 0 && tx < W && ty >= 0 && ty < srows && zz - 0.85 > ZB[ty * W + tx]) {
                            CH[ty * W + tx] = '+'; CO[ty * W + tx] = halo;
                        }
                    }
                }
            } else {
                CH[i] = lit ? '-' : ':';
                CO[i] = fresh ? '#ffffff' : lit ? col : '#1d3625';
            }
        }

        // 4. Ngôi sao 3D tỏa sáng trên đỉnh
        if (t >= STAR_AT) {
            const grow = Math.min(1, (t - STAR_AT) / 0.9), tw = Math.floor(f / 4) % 2, step = Math.max(0.06, 0.22 / Sz);
            for (const [dx, dy, dz, len0] of sdirs) {
                const len = len0 * grow;
                const rdx = dx * c + dz * s, rdz = -dx * s + dz * c, rdy = dy * CP - rdz * SP;
                const xs = Math.abs(rdx * ASPECT), ys = Math.abs(rdy);
                const ch = ys > 2.4 * xs ? '|' : xs > 2.4 * ys ? '-' : (rdx * -rdy > 0 ? '\\' : '/');
                for (let u = step; u <= len; u += step) {
                    const x = dx * u, y = STAR_Y + dy * u, z = dz * u;
                    const rz = -x * s + z * c, rzz = y * SP + rz * CP, pp = D / (D - rzz);
                    const sx = (cx + (x * c + z * s) * k * pp + 0.5) | 0;
                    const sy = (oy - (y * CP - rz * SP) * Sz * pp + 0.5) | 0;
                    if (sx < 0 || sx >= W || sy < 0 || sy >= srows) continue;
                    const i = sy * W + sx, zz = rzz + 6;
                    if (zz > ZB[i]) {
                        ZB[i] = zz; CH[i] = ch;
                        CO[i] = (u < 0.65 || (tw && u > len - 0.45)) ? '#ffffff' : (tw ? '#ffe666' : '#ffc233');
                    }
                }
            }
            const pp = D / (D - STAR_Y * SP);
            const sy = (oy - STAR_Y * CP * Sz * pp + 0.5) | 0, sx = (cx + 0.5) | 0;
            if (sy >= 0 && sy < srows && sx >= 0 && sx < W) { CH[sy * W + sx] = '@'; CO[sy * W + sx] = '#ffffff'; }
        }

        // 5. Sao trời nền sau
        for (let q = 0; q < sky.length; q++) {
            const st = sky[q];
            if (CO[st.i] === null) {
                const v = Math.sin(t * 2.1 + st.ph);
                CH[st.i] = st.g; CO[st.i] = SKY[v > 0.82 ? 3 : v > 0.2 ? 2 : v > -0.45 ? 1 : 0];
            }
        }

        // 6. Tuyết rơi đa lớp chiều sâu
        const { nearSnowIndex, nearSnowGlyph } = scene;
        let nearCount = 0;
        for (let q = 0; q < snow.length; q++) {
            if (!snowEnabled) continue;
            const p = snow[q];
            const sx = (((p.x | 0) % W) + W) % W, sy = p.y | 0;
            if (sy >= 0 && sy < srows) {
                const i = sy * W + sx;
                if (p.depth > 0.78) { nearSnowIndex[nearCount] = i; nearSnowGlyph[nearCount++] = p.g; }
                else if (CO[i] === null || (CH[i] === '.' && CO[i] === SKY[0])) {
                    CH[i] = p.g; CO[i] = p.depth > 0.42 ? '#c4cee8' : '#7381a6';
                }
            }
            if (!paused) {
                p.y += p.vy * dtf;
                const wind = reduced ? .02 : Math.sin(t * .21) * .11 + Math.max(-.38, Math.min(.38, velocityX * 3));
                p.x += (Math.sin(t * 1.5 + p.ph) * .2 + .03 + wind) * dtf;
                if (p.y >= srows) { p.y = -Math.random() * 4; p.x = Math.random() * W; }
            }
        }
        for (let q = 0; q < nearCount; q++) { CH[nearSnowIndex[q]] = nearSnowGlyph[q]; CO[nearSnowIndex[q]] = '#f4f8ff'; }

        // 7. Pháo hoa & chữ chúc mừng
        drawFw(W, srows);
        drawMeteor(W, srows);
        drawAsciiGreeting(W, H, t);
        drawChargeRing(W, srows);

        // 8. Vẽ ra canvas theo từng cụm cùng màu
        ctx.clearRect(0, 0, cv.width, cv.height);
        for (let r = 0; r < H; r++) {
            const rowOff = r * W;
            let col = null, run = '', start = 0;
            for (let q = 0; q < W; q++) {
                const cc = CO[rowOff + q];
                if (cc !== col) {
                    if (col && run) { ctx.fillStyle = col; ctx.fillText(run, offx + start * cw, r * chh); }
                    col = cc; start = q; run = '';
                }
                run += CH[rowOff + q];
            }
            if (col && run) { ctx.fillStyle = col; ctx.fillText(run, offx + start * cw, r * chh); }
        }
    }

    function drawAsciiGreeting(W, H, t) {
        if (t < STAR_AT || !scene || !scene.ascii) return;
        const { lines, maxWidth, cell, lineH, top } = scene.ascii;
        const time = t - STAR_AT;
        const reveal = Math.min(maxWidth + 2, time * (maxWidth / 1.45));
        for (let l = 0; l < lines.length; l++) {
            const text = lines[l], width = (text.length * 6 - 1) * cell;
            const left = Math.floor((W - width) / 2);
            const y0 = top + l * lineH;
            for (let n = 0; n < text.length; n++) {
                const bits = ASCII_FONT[text[n]];
                if (!bits) continue;
                for (let py = 0; py < 5; py++) for (let px = 0; px < 5; px++) {
                    if (bits[py * 5 + px] !== '1') continue;
                    const x0 = left + (n * 6 + px) * cell;
                    const y = y0 + py * cell;
                    const distance = Math.abs((x0 + cell / 2) - W / 2) / Math.max(1, maxWidth / 2);
                    if (distance * (maxWidth / 2) > reveal) continue;
                    const position = Math.max(0, Math.min(.999, (x0 + cell / 2 - left) / Math.max(1, width)));
                    const segment = position * 3, stop = Math.min(2, Math.floor(segment)), mix = segment - stop;
                    const shimmer = .08 + .18 * (Math.sin(time * 3.2 - position * 8) * .5 + .5);
                    let red = TITLE_PALETTE[stop][0] + (TITLE_PALETTE[stop + 1][0] - TITLE_PALETTE[stop][0]) * mix;
                    let green = TITLE_PALETTE[stop][1] + (TITLE_PALETTE[stop + 1][1] - TITLE_PALETTE[stop][1]) * mix;
                    let blue = TITLE_PALETTE[stop][2] + (TITLE_PALETTE[stop + 1][2] - TITLE_PALETTE[stop][2]) * mix;
                    red += (255 - red) * shimmer; green += (255 - green) * shimmer; blue += (255 - blue) * shimmer;
                    const glint = Math.sin(time * 5 - distance * 8) > .94;
                    const col = glint ? '#ffffff' : rgbCol(red | 0, green | 0, blue | 0);
                    for (let sy = 0; sy < cell; sy++) for (let sx = 0; sx < cell; sx++) {
                        const xx = x0 + sx, yy = y + sy;
                        if (xx >= 0 && xx < W && yy >= 0 && yy < H) { CH[yy * W + xx] = '#'; CO[yy * W + xx] = col; }
                    }
                }
            }
        }
    }

    function drawChargeRing(W, H) {
        if (pointers.size !== 1) return;
        const p = pointers.values().next().value;
        const elapsed = performance.now() - p.at;
        if (elapsed < 180) return;
        const cx = (p.x - offx) / cw | 0, cy = p.y / chh | 0;
        const radius = 1 + Math.min(2, elapsed / 420);
        const extent = Math.min(12, Math.floor((elapsed / 90) % 13));
        for (let i = 0; i < extent; i++) {
            const a = i / 12 * TAU, x = Math.round(cx + Math.cos(a) * radius), y = Math.round(cy + Math.sin(a) * radius);
            if (x >= 0 && x < W && y >= 0 && y < H) { CH[y * W + x] = '.:*@*:. :*@*:'[i]; CO[y * W + x] = elapsed > 520 ? '#fff8e8' : '#f3d98b'; }
        }
    }

    function drawMeteor(W, H) {
        if (meteorLife <= 0) return;
        for (let i = 5; i >= 0; i--) {
            const x = Math.round(meteorX - meteorVX * i * .035), y = Math.round(meteorY - meteorVY * i * .035);
            if (x < 0 || x >= W || y < 0 || y >= H) continue;
            const index = y * W + x;
            CH[index] = i === 0 ? '*' : i < 3 ? '+' : '.';
            CO[index] = i === 0 ? '#fff8e8' : i < 3 ? '#f3d98b' : '#a9caff';
        }
    }

    // ---------------------------------------------------------------- pháo hoa (scale theo lưới HD)
    const FW_COLORS = [[255, 80, 80], [255, 215, 72], [90, 224, 255], [255, 92, 220], [120, 255, 128], [176, 124, 255], [255, 152, 62], [255, 255, 255]];
    const FW_RGBA = FW_COLORS.map(rgb => [0, 1, 2, 3, 4].map(a => `rgba(${rgb[0]},${rgb[1]},${rgb[2]},${.3 + .175 * a})`));
    const rockets = [], sparks = [], sparkPool = [];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pickC = () => FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];
    function addSpark(x, y, vx, vy, max, g, c, flash) {
        const q = sparkPool.pop() || {};
        q.x = x; q.y = y; q.vx = vx; q.vy = vy; q.life = 0; q.max = max; q.g = g; q.c = c; q.flash = flash || 0;
        sparks.push(q);
    }

    function launch(px, py) {
        if (!scene) return;
        const x = (px - offx) / cw, y = Math.min(py / chh, scene.srows - 2), y0 = scene.H - 4;
        rockets.push({ x, y: y0, y0, ty: y, t: 0, dur: Math.min(0.9, Math.max(0.3, 0.3 + (y0 - y) * 0.008)), c: pickC() });
    }
    function burst(x, y, c, charged = false) {
        const sc = scene ? Math.max(0.9, scene.srows / 68) : 1;
        const type = Math.floor(Math.random() * 4), n = charged ? 260 : type === 1 ? 76 : type === 3 ? 96 : 120, c2 = pickC();
        for (let i = 0; i < n; i++) {
            const a = type === 1 ? TAU * i / n : Math.random() * TAU;
            const sp = (type === 1 ? 17 : type === 2 ? rnd(8, 22) : rnd(3, 26) * Math.random() + 4) * sc;
            const heartX = 16 * Math.pow(Math.sin(a), 3), heartY = 13 * Math.cos(a) - 5 * Math.cos(2 * a) - 2 * Math.cos(3 * a) - Math.cos(4 * a);
            const vx = type === 3 ? heartX * .85 * sc : Math.cos(a) * sp * ASPECT;
            const vy = type === 3 ? -heartY * .85 * sc : Math.sin(a) * sp;
            addSpark(x, y, vx, vy, type === 2 ? rnd(1.6, 2.6) : rnd(1.0, 1.9), (type === 2 ? 14 : 8) * sc, i % 3 ? c : c2);
        }
        for (let i = 0; i < 12; i++) addSpark(x, y, rnd(-5, 5) * sc, rnd(-4, 4) * sc, 0.35, 0, FW_COLORS[7], 1);
    }
    function updateFw(dt) {
        const sc = scene ? Math.max(0.9, scene.srows / 68) : 1;
        for (let i = rockets.length - 1; i >= 0; i--) {
            const r = rockets[i];
            r.t += dt;
            const p = Math.min(1, r.t / r.dur), e = 1 - (1 - p) * (1 - p);
            r.y = r.y0 + (r.ty - r.y0) * e;
            addSpark(r.x, r.y, rnd(-3, 3) * sc, rnd(2, 7) * sc, 0.45, 4 * sc, FW_COLORS[6]);
            if (p >= 1) { burst(r.x, r.y, r.c); rockets[i] = rockets[rockets.length - 1]; rockets.pop(); }
        }
        const drag = Math.pow(0.1, dt);
        for (let i = sparks.length - 1; i >= 0; i--) {
            const q = sparks[i];
            q.life += dt;
            if (q.life >= q.max) { sparks[i] = sparks[sparks.length - 1]; sparks.pop(); if (sparkPool.length < 1800) sparkPool.push(q); continue; }
            q.vx *= drag; q.vy = q.vy * drag + q.g * dt;
            q.x += q.vx * dt; q.y += q.vy * dt;
        }
        while (sparks.length > 3200) { const q = sparks.pop(); if (sparkPool.length < 1800) sparkPool.push(q); }
    }
    function drawFw(W, srows) {
        for (let idx = 0; idx < sparks.length; idx++) {
            const q = sparks[idx];
            const x = (q.x + 0.5) | 0, y = (q.y + 0.5) | 0;
            if (x < 0 || x >= W || y < 0 || y >= srows) continue;
            const fr = 1 - q.life / q.max, i = y * W + x;
            CH[i] = q.flash ? '@' : fr > 0.7 ? '@' : fr > 0.45 ? '*' : fr > 0.25 ? '+' : fr > 0.1 ? '.' : ',';
            const colorIndex = Math.max(0, FW_COLORS.indexOf(q.c));
            const alphaIndex = Math.max(0, Math.min(4, Math.ceil(fr * 4)));
            CO[i] = FW_RGBA[colorIndex][alphaIndex];
            if ((idx + ((fr * 11) | 0)) % 17 === 0) { CH[i] = '*'; CO[i] = '#ffffff'; }
        }
        for (let idx = 0; idx < rockets.length; idx++) {
            const r = rockets[idx];
            const x = (r.x + 0.5) | 0, y = (r.y + 0.5) | 0;
            if (x >= 0 && x < W && y >= 0 && y < srows) { CH[y * W + x] = '|'; CO[y * W + x] = '#fff2c4'; }
        }
    }

    // ---------------------------------------------------------------- điều khiển 3D mở rộng
    let paused = false, angle = 0, last = performance.now(), clock = 0, fpsSmooth = 60, qualityChangedAt = 0, starBurstDone = false;
    let meteorWait = 13, meteorLife = 0, meteorX = 0, meteorY = 0, meteorVX = 0, meteorVY = 0;
    let dragging = false, velocityX = 0, velocityY = 0, frameId = 0, lastAurora = 0;
    let lastTapAt = 0, targetAngle = 0, targetPitch = pitch;
    const pointers = new Map();
    let pinchBase = 0, pinchZoom = 1, pinchY = 0, pinchPitch = pitch;
    const queueFrame = () => { if (sceneStarted && !document.hidden && !frameId) frameId = requestAnimationFrame(frame); };
    const storage = app.ui.storage;
    const isCoarsePointer = app.ui.isCoarsePointer;
    paletteIndex = Math.max(0, Math.min(3, Number(storage.get('palette')) || 0));
    for (let i = 0; i < 3; i++) tintCurrent[i] = tintTarget[i] = PALETTES[paletteIndex][i];

    function saveGreetingCard() {
        if (!sceneStarted) return;
        const out = document.createElement('canvas'); out.width = cv.width; out.height = cv.height;
        const outCtx = out.getContext('2d');
        const bg = outCtx.createLinearGradient(0, 0, 0, out.height);
        bg.addColorStop(0, '#030616'); bg.addColorStop(1, '#101d43');
        outCtx.fillStyle = bg; outCtx.fillRect(0, 0, out.width, out.height);
        if (auroraCanvas) outCtx.drawImage(auroraCanvas, 0, 0, out.width, out.height);
        outCtx.drawImage(cv, 0, 0);
        const name = storage.get('name') || 'bạn';
        outCtx.fillStyle = '#fff8e8'; outCtx.textAlign = 'center';
        outCtx.font = `600 ${Math.max(18, Math.min(34, out.width / 30))}px Georgia,serif`;
        outCtx.shadowColor = 'rgba(243,217,139,.48)'; outCtx.shadowBlur = 18;
        outCtx.fillText(`Giáng sinh an lành, ${name}!`, out.width / 2, out.height - Math.max(28, out.height * .07));
        out.toBlob(blob => {
            if (!blob) { showToast('Chưa thể tạo ảnh thiệp'); return; }
            const url = URL.createObjectURL(blob), link = document.createElement('a');
            link.href = url; link.download = 'christmas-greeting.png'; link.click();
            setTimeout(() => URL.revokeObjectURL(url), 1500); showToast('Đã lưu thiệp PNG');
        }, 'image/png');
    }

    const toastEl = document.getElementById('app-toast');
    const showToast = (message, duration) => app.ui.toast(toastEl, message, duration);
    const overlay = document.getElementById('shortcut-overlay');
    const shortcutCard = overlay?.querySelector('.shortcut-card');
    let helpReturnFocus = null;
    cv.tabIndex = 0;

    const openHelp = () => {
        if (!overlay) return;
        helpReturnFocus = document.activeElement;
        overlay.hidden = false;
        shortcutCard?.focus({ preventScroll: true });
    };
    const closeHelp = () => {
        if (!overlay) return;
        overlay.hidden = true;
        if (helpReturnFocus && helpReturnFocus.focus && document.contains(helpReturnFocus)) {
            helpReturnFocus.focus({ preventScroll: true });
        } else {
            cv.focus({ preventScroll: true });
        }
    };
    document.getElementById('shortcut-close')?.addEventListener('click', closeHelp);
    overlay?.addEventListener('click', e => { if (e.target === overlay) closeHelp(); });
    document.getElementById('rename-trigger')?.addEventListener('click', () => {
        closeHelp();
        const welcome = document.getElementById('welcome-screen');
        welcome.hidden = false; welcome.classList.remove('is-leaving');
        document.body.classList.add('awaiting-name');
        syncVisualViewport();
        guestNameInput.value = guestNameInput.value || storage.get('name') || '';
        guestNameInput.focus();
    });

    addEventListener('keydown', e => {
        if (e.key === 'Escape' && overlay && !overlay.hidden) { closeHelp(); return; }
        if (overlay && !overlay.hidden) return;
        if (!sceneStarted || e.ctrlKey || e.metaKey || e.altKey) return;
        const active = document.activeElement;
        if (active && (active.matches('input,textarea,select') || active.isContentEditable)) return;
        if (active && active.matches('button,[role="button"]') && (e.key === ' ' || e.key === 'Enter')) return;
        if (e.key === '?' || e.key === 'F1') { e.preventDefault(); openHelp(); return; }
        const key = e.key.toLowerCase();
        if (key === ' ') { e.preventDefault(); paused = !paused; showToast(paused ? 'Cảnh đã tạm dừng' : 'Cảnh tiếp tục'); }
        else if (key === 'f') {
            const request = document.fullscreenElement ? document.exitFullscreen?.() : document.documentElement.requestFullscreen?.();
            if (!request) showToast('Thiết bị này không hỗ trợ toàn màn hình');
            else Promise.resolve(request).then(() => showToast('Đã đổi chế độ toàn màn hình')).catch(() => showToast('Thiết bị này không hỗ trợ toàn màn hình'));
        } else if (key === 'r') { clock = 0; starBurstDone = false; paused = false; angle = targetAngle = 0; pitch = targetPitch = .28; zoom = zoomTarget = 1; showToast('Cây đang mọc lại'); }
        else if (key === 'l') { manualLedMode = manualLedMode >= 4 ? -1 : manualLedMode + 1; showToast('Đèn: ' + LED_MODES[manualLedMode + 1]); }
        else if (key === 'm') { audioActions?.toggle(); showToast('Đã đổi trạng thái nhạc'); }
        else if (key === 'n') { audioActions?.next(); }
        else if (key === 'p') { audioActions?.previous(); }
        else if (key === '[') { audioActions?.volume(-.05); }
        else if (key === ']') { audioActions?.volume(.05); }
        else if (key === '+' || key === '=') { zoomTarget = Math.min(1.45, zoomTarget * 1.08); showToast('Đã phóng to'); }
        else if (key === '-') { zoomTarget = Math.max(.72, zoomTarget / 1.08); showToast('Đã thu nhỏ'); }
        else if (key === 'arrowleft') { targetAngle -= .18; showToast('Đang xoay cây'); }
        else if (key === 'arrowright') { targetAngle += .18; showToast('Đang xoay cây'); }
        else if (key === 'arrowup') { targetPitch = Math.max(.06, targetPitch - .06); showToast('Đang nghiêng góc nhìn'); }
        else if (key === 'arrowdown') { targetPitch = Math.min(.62, targetPitch + .06); showToast('Đang nghiêng góc nhìn'); }
        else if (key === 's') { snowEnabled = !snowEnabled; showToast(snowEnabled ? 'Đã bật tuyết' : 'Đã tắt tuyết'); }
        else if (key === 'g') { showFireworks = !showFireworks; showToast(showFireworks ? 'Đã bật pháo hoa' : 'Đã tắt pháo hoa'); }
        else if (key === 'c') { paletteIndex = (paletteIndex + 1) % PALETTES.length; for (let i = 0; i < 3; i++) tintTarget[i] = PALETTES[paletteIndex][i]; storage.set('palette', paletteIndex); showToast(['Đêm xanh', 'Rạng đông', 'Vàng ấm', 'Băng tuyết'][paletteIndex]); }
        else if (key === 'h') { document.body.classList.toggle('ui-hidden'); showToast(document.body.classList.contains('ui-hidden') ? 'Đã ẩn giao diện' : 'Đã hiện giao diện'); }
        else if (key === 'b') { saveGreetingCard(); }
        else return;
        queueFrame();
    });

    const pointerDistance = () => {
        if (pointers.size < 2) return 0;
        const points = Array.from(pointers.values());
        return Math.hypot(points[0].x - points[1].x, points[0].y - points[1].y);
    };
    cv.addEventListener('pointerdown', e => {
        pointers.set(e.pointerId, { x: e.clientX, y: e.clientY, startX: e.clientX, startY: e.clientY, at: performance.now(), charged: false });
        if (pointers.size === 1) {
            dragging = false;
            velocityX = velocityY = 0;
        } else if (pointers.size === 2) {
            velocityX = velocityY = 0;
            pinchBase = pointerDistance();
            pinchZoom = zoomTarget;
            const pts = Array.from(pointers.values());
            pinchY = (pts[0].y + pts[1].y) / 2;
            pinchPitch = targetPitch;
        }
        try { cv.setPointerCapture(e.pointerId); } catch (_) {}
    });
    cv.addEventListener('pointermove', e => {
        const p = pointers.get(e.pointerId); if (!p) return;
        const dx = e.clientX - p.x, dy = e.clientY - p.y;
        p.x = e.clientX; p.y = e.clientY;
        if (pointers.size >= 2) {
            const dist = pointerDistance(), points = Array.from(pointers.values()), meanY = (points[0].y + points[1].y) / 2;
            zoomTarget = Math.max(.72, Math.min(1.45, pinchZoom * dist / Math.max(1, pinchBase)));
            targetPitch = Math.max(.06, Math.min(.62, pinchPitch + (meanY - pinchY) * .003));
            queueFrame(); return;
        }
        if (Math.hypot(e.clientX - p.startX, e.clientY - p.startY) > 8) { dragging = true; cv.classList.add('dragging'); }
        if (dragging) {
            velocityX = dx * .011; velocityY = dy * .005;
            targetAngle += velocityX; targetPitch = Math.max(.06, Math.min(.62, targetPitch + velocityY));
            queueFrame();
        }
    });
    const endPointer = e => {
        const p = pointers.get(e.pointerId); if (!p) return;
        const held = performance.now() - p.at > 520, moved = Math.hypot(p.x - p.startX, p.y - p.startY) > 8;
        if (pointers.size === 1 && !moved && scene) {
            const now = performance.now();
            if (held) {
                burst((p.x - offx) / cw, Math.min(p.y / chh, scene.srows - 2), pickC(), true);
                if (!reduced) navigator.vibrate?.(14);
            } else if (now - lastTapAt < 320) {
                targetAngle = 0; targetPitch = .28; zoomTarget = 1;
                showToast('Đã đặt lại góc nhìn');
                lastTapAt = 0;
            } else {
                launch(p.x, p.y);
                lastTapAt = now;
            }
        }
        pointers.delete(e.pointerId);
        if (pointers.size === 1) {
            const remaining = pointers.values().next().value;
            remaining.startX = remaining.x; remaining.startY = remaining.y; remaining.at = performance.now();
        }
        dragging = false; cv.classList.remove('dragging'); queueFrame();
    };
    cv.addEventListener('pointerup', endPointer);
    cv.addEventListener('pointercancel', endPointer);
    cv.addEventListener('dblclick', e => { e.preventDefault(); targetAngle = 0; targetPitch = .28; zoomTarget = 1; queueFrame(); });
    cv.addEventListener('wheel', e => { e.preventDefault(); zoomTarget = Math.max(.72, Math.min(1.45, zoomTarget * (e.deltaY > 0 ? .94 : 1.06))); queueFrame(); }, { passive: false });

    let resizeTimer;
    const scheduleLayout = () => {
        syncVisualViewport();
        if (!sceneStarted) return;
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => {
            syncAudioBarHeight();
            const w = Math.round(window.visualViewport?.width || document.documentElement.clientWidth);
            const h = Math.round(window.visualViewport?.height || document.documentElement.clientHeight);
            if (!scene || Math.abs(viewportW - w) < 6 && Math.abs(viewportH - h) < 6) return;
            layout(); resizeAurora();
            drawAurora(reduced ? 0 : performance.now());
            queueFrame();
        }, 160);
    };
    addEventListener('resize', scheduleLayout);
    addEventListener('orientationchange', scheduleLayout);
    window.visualViewport?.addEventListener('resize', scheduleLayout);

    // ---------------------------------------------------------------- UI: Lời chúc thu gọn & Trình phát nhạc
    const holidayMusic = document.getElementById('holiday-music');
    const audioPlayer = document.getElementById('audio-player');
    const audioPlayerBar = document.getElementById('audio-player-bar');
    const audioToggle = document.getElementById('audio-toggle');
    const audioListToggle = document.getElementById('audio-list-toggle');
    const audioPlaylist = document.getElementById('audio-playlist');
    const audioTrackList = document.getElementById('audio-track-list');
    const audioTrackTitle = document.getElementById('current-track-title');
    const audioTrackCount = document.getElementById('audio-track-count');
    const welcomeScreen = document.getElementById('welcome-screen');
    const greetingForm = document.getElementById('greeting-form');
    const guestNameInput = document.getElementById('guest-name');
    const personalGreeting = document.getElementById('personal-greeting');
    const greetingToggle = document.getElementById('greeting-toggle');
    const personalGreetingBody = document.getElementById('personal-greeting-body');
    const greetingStateHint = document.getElementById('greeting-state-hint');
    const audioProgress = document.getElementById('audio-progress');

    const params = new URLSearchParams(location.search);
    guestNameInput.value = (params.get('name') || storage.get('name') || '').slice(0, 32);
    guestNameInput.addEventListener('keydown', e => {
        if (e.key === 'Escape' && sceneStarted) {
            e.preventDefault(); welcomeScreen.hidden = true;
            document.body.classList.remove('awaiting-name');
            cv.focus({ preventScroll: true }); queueFrame();
        }
    });

    function syncGreetingHint() {
        if (!greetingStateHint) return;
        greetingStateHint.textContent = isCoarsePointer() ? 'Chạm để thu gọn' : 'Thu gọn';
    }
    syncGreetingHint();

    function setGreetingCollapsed(collapsed) {
        if (!personalGreeting || !greetingToggle) return;
        personalGreeting.classList.toggle('is-collapsed', collapsed);
        greetingToggle.setAttribute('aria-expanded', String(!collapsed));
    }

    if (greetingToggle) {
        let lpTimer = 0, lpFired = false, lpStartX = 0, lpStartY = 0;
        const cancelLongPress = () => { if (lpTimer) { clearTimeout(lpTimer); lpTimer = 0; } };

        greetingToggle.addEventListener('pointerdown', e => {
            if (e.button && e.button !== 0) return;
            lpFired = false;
            lpStartX = e.clientX;
            lpStartY = e.clientY;
            cancelLongPress();
            lpTimer = setTimeout(() => {
                lpTimer = 0;
                lpFired = true;
                openHelp();
                if (!reduced) navigator.vibrate?.(10);
            }, 460);
        });
        greetingToggle.addEventListener('pointermove', e => {
            if (!lpTimer) return;
            if (Math.hypot(e.clientX - lpStartX, e.clientY - lpStartY) > 8) cancelLongPress();
        });
        greetingToggle.addEventListener('pointerup', cancelLongPress);
        greetingToggle.addEventListener('pointercancel', cancelLongPress);
        greetingToggle.addEventListener('pointerleave', cancelLongPress);

        greetingToggle.addEventListener('click', () => {
            if (lpFired) { lpFired = false; return; }
            const sel = window.getSelection?.();
            if (sel && sel.toString().length > 0) return;
            setGreetingCollapsed(!personalGreeting.classList.contains('is-collapsed'));
        });
        greetingToggle.addEventListener('keydown', e => {
            if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                setGreetingCollapsed(!personalGreeting.classList.contains('is-collapsed'));
            }
        });
    }

    const fallbackTracks = [
        { title: 'Last Christmas', file: 'last-christmas.m4a' },
        { title: 'sound', file: 'sound.mp3' }
    ];
    let audioTracks = fallbackTracks;
    let currentTrackIndex = Math.max(0, Math.min(1, Number(storage.get('track')) || 0));
    let greetingSubmitted = false;

    const trackUrl = file => `assets/audio/${file.split(/[\\/]/).filter(part => part && part !== '..').map(encodeURIComponent).join('/')}`;

    if (holidayMusic && audioPlayer) {
        const savedVolume = storage.get('volume');
        const preferredVolume = savedVolume === null ? .42 : Math.max(0, Math.min(1, Number(savedVolume) || 0));
        let targetVolume = preferredVolume, analyser = null, analyserData = null, audioCtx = null;
        holidayMusic.volume = 0;

        function setProgressUI(ratio) {
            if (!audioProgress) return;
            const clamped = Math.max(0, Math.min(1, Number.isFinite(ratio) ? ratio : 0));
            const pct = (clamped * 100).toFixed(2) + '%';
            audioProgress.value = String(Math.round(clamped * 1000));
            audioProgress.style.setProperty('--progress', pct);
        }
        setProgressUI(0);

        function setupAnalyser() {
            if (analyser || location.protocol === 'file:' || !/^https?:$/.test(location.protocol)) return;
            try {
                const sourceUrl = new URL(holidayMusic.currentSrc || holidayMusic.src, location.href);
                if (sourceUrl.origin !== location.origin) return;
                const AudioCtx = window.AudioContext || window.webkitAudioContext;
                if (!AudioCtx) return;
                audioCtx = new AudioCtx(); analyser = audioCtx.createAnalyser(); analyser.fftSize = 64;
                analyserData = new Uint8Array(analyser.frequencyBinCount);
                const source = audioCtx.createMediaElementSource(holidayMusic);
                source.connect(analyser); analyser.connect(audioCtx.destination);
                audioCtx.resume().catch(() => {});
            } catch (_) { analyser = null; analyserData = null; }
        }

        audioFrameUpdate = dt => {
            const playing = !holidayMusic.paused && !holidayMusic.ended;
            const desired = playing ? targetVolume * (document.hidden ? .72 : 1) : holidayMusic.volume;
            if (playing) holidayMusic.volume += (desired - holidayMusic.volume) * Math.min(1, dt * 2.2);
            if (analyser && analyserData && manualLedMode === 4) {
                analyser.getByteFrequencyData(analyserData);
                let sum = 0; for (let i = 2; i < analyserData.length; i++) sum += analyserData[i];
                audioPulse += ((sum / Math.max(1, (analyserData.length - 2) * 255)) - audioPulse) * .16;
            } else audioPulse += ((playing ? .28 + .22 * (Math.sin(clock * 5.8) * .5 + .5) : .1) - audioPulse) * .08;
        };

        const formatFor = file => {
            const ext = file.split('.').pop().toLowerCase();
            const formats = {
                mp3: 'MP3', m4a: 'M4A', mp4: 'MP4 AUDIO', aac: 'AAC',
                ogg: 'OGG', oga: 'OGA', opus: 'OPUS', wav: 'WAV',
                flac: 'FLAC', webm: 'WEBM AUDIO', weba: 'WEBA',
                aif: 'AIFF', aiff: 'AIFF'
            };
            return formats[ext] || null;
        };

        const playTrack = async index => {
            if (!audioTracks.length) return;
            currentTrackIndex = (index + audioTracks.length) % audioTracks.length;
            storage.set('track', currentTrackIndex);
            const track = audioTracks[currentTrackIndex];
            holidayMusic.src = trackUrl(track.file);
            holidayMusic.load();
            setProgressUI(0);
            renderAudioTracks();
            syncAudioPlayer();
            setupAnalyser();
            try { await holidayMusic.play(); holidayMusic.volume = Math.min(holidayMusic.volume, .03); queueFrame(); } catch (_) { syncAudioPlayer(); }
        };

        function syncAudioPlayer() {
            const playing = !holidayMusic.paused && !holidayMusic.ended;
            audioPlayer.classList.toggle('is-playing', playing);
            audioToggle.setAttribute('aria-label', playing ? 'Dừng nhạc' : 'Phát nhạc');
            audioToggle.title = playing ? 'Dừng nhạc' : 'Phát nhạc';
            audioToggle.querySelector('.audio-toggle__play').hidden = playing;
            audioToggle.querySelector('.audio-toggle__pause').hidden = !playing;
            audioTrackTitle.textContent = audioTracks[currentTrackIndex]?.title || 'Chưa chọn nhạc';
        }

        function renderAudioTracks() {
            audioTrackList.replaceChildren();
            audioTrackCount.textContent = `${audioTracks.length} BÀI`;
            audioTracks.forEach((track, index) => {
                const row = document.createElement('button');
                row.type = 'button';
                row.className = 'audio-track';
                row.setAttribute('aria-current', index === currentTrackIndex ? 'true' : 'false');
                row.addEventListener('click', () => playTrack(index));

                const disc = document.createElement('span');
                disc.className = 'audio-track__disc';
                disc.setAttribute('aria-hidden', 'true');
                disc.innerHTML = '<svg viewBox="0 0 20 20"><path d="M8 4v9.2a2.4 2.4 0 1 1-1.2-2.1V6l8-1.8v7a2.4 2.4 0 1 1-1.2-2.1V3L8 4.4Z" fill="currentColor"/></svg>';

                const meta = document.createElement('span');
                meta.className = 'audio-track__meta';
                const name = document.createElement('span');
                name.className = 'audio-track__name';
                name.textContent = track.title;
                const format = document.createElement('span');
                format.className = 'audio-track__format';
                format.textContent = formatFor(track.file) || 'AUDIO';
                meta.append(name, format);

                const check = document.createElement('span');
                check.className = 'audio-track__check';
                check.setAttribute('aria-hidden', 'true');
                check.textContent = '✓';
                row.append(disc, meta, check);
                audioTrackList.appendChild(row);
            });
        }

        const closeAudioList = () => {
            audioPlaylist.hidden = true;
            audioListToggle.setAttribute('aria-expanded', 'false');
            document.body.classList.remove('playlist-open');
        };

        const openAudioList = () => {
            audioPlaylist.hidden = false;
            audioListToggle.setAttribute('aria-expanded', 'true');
            document.body.classList.add('playlist-open');
            // Trên điện thoại dọc, tự thu gọn thẻ lời chúc để nhường không gian cho danh sách nhạc
            if (viewportW <= 600 && viewportH > viewportW) {
                setGreetingCollapsed(true);
            }
        };

        audioToggle.addEventListener('click', () => {
            if (holidayMusic.paused || holidayMusic.ended) {
                setupAnalyser();
                holidayMusic.play().then(() => { holidayMusic.volume = Math.min(holidayMusic.volume, .03); queueFrame(); }).catch(() => showToast('Không phát được file âm thanh này'));
            } else {
                holidayMusic.pause();
            }
        });
        audioListToggle.addEventListener('click', () => {
            if (audioPlaylist.hidden) openAudioList();
            else closeAudioList();
        });
        document.addEventListener('pointerdown', event => {
            if (!audioPlayer.contains(event.target)) closeAudioList();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeAudioList();
        });

        holidayMusic.addEventListener('play', syncAudioPlayer);
        holidayMusic.addEventListener('pause', syncAudioPlayer);
        holidayMusic.addEventListener('ended', () => { if (audioTracks.length > 1) playTrack(currentTrackIndex + 1); else syncAudioPlayer(); });
        holidayMusic.addEventListener('error', () => { syncAudioPlayer(); showToast('File âm thanh bị lỗi hoặc không được hỗ trợ'); });
        holidayMusic.addEventListener('loadedmetadata', () => {
            if (Number.isFinite(holidayMusic.duration) && holidayMusic.duration > 0) {
                setProgressUI(holidayMusic.currentTime / holidayMusic.duration);
            } else {
                setProgressUI(0);
            }
        });
        holidayMusic.addEventListener('timeupdate', () => {
            if (!audioProgress || !Number.isFinite(holidayMusic.duration) || holidayMusic.duration <= 0) return;
            setProgressUI(holidayMusic.currentTime / holidayMusic.duration);
        });
        audioProgress?.addEventListener('input', () => {
            const ratio = Math.max(0, Math.min(1, Number(audioProgress.value) / 1000));
            audioProgress.style.setProperty('--progress', (ratio * 100).toFixed(2) + '%');
            if (Number.isFinite(holidayMusic.duration) && holidayMusic.duration > 0) {
                holidayMusic.currentTime = ratio * holidayMusic.duration;
            }
        });
        document.addEventListener('visibilitychange', () => { holidayMusic.volume = targetVolume * (document.hidden ? .72 : 1); if (!document.hidden) queueFrame(); });

        // Vuốt ngang trên thanh nhạc để đổi bài (bỏ qua nếu bắt đầu từ #audio-progress hoặc danh sách nhạc)
        let swipeActive = false, swipeStartX = 0, swipeStartY = 0;
        let audioBarTapAt = 0;

        audioPlayer.addEventListener('pointerdown', e => {
            if (e.target.closest('#audio-progress, .audio-playlist')) {
                swipeActive = false;
                return;
            }
            swipeActive = true;
            swipeStartX = e.clientX;
            swipeStartY = e.clientY;
        });
        audioPlayer.addEventListener('pointerup', e => {
            if (!swipeActive) return;
            swipeActive = false;
            const dx = e.clientX - swipeStartX, dy = e.clientY - swipeStartY;
            if (Math.abs(dx) > 55 && Math.abs(dy) < 32) {
                dx < 0 ? playTrack(currentTrackIndex + 1) : playTrack(currentTrackIndex - 1);
                return;
            }
            // Chạm đúp vùng thanh nhạc (không phải nút phát hoặc thanh tua) để mở bảng hướng dẫn
            if (Math.abs(dx) < 10 && Math.abs(dy) < 10 && audioPlayerBar && audioPlayerBar.contains(e.target) && !e.target.closest('#audio-toggle, #audio-progress')) {
                const now = performance.now();
                if (now - audioBarTapAt < 320) {
                    audioBarTapAt = 0;
                    closeAudioList();
                    openHelp();
                } else {
                    audioBarTapAt = now;
                }
            }
        });
        audioPlayer.addEventListener('pointercancel', () => { swipeActive = false; });

        audioActions = {
            toggle() { if (holidayMusic.paused) { setupAnalyser(); holidayMusic.play().then(() => queueFrame()).catch(() => showToast('Không phát được nhạc')); } else holidayMusic.pause(); },
            next() { playTrack(currentTrackIndex + 1); showToast('Đã chuyển bài tiếp theo'); },
            previous() { playTrack(currentTrackIndex - 1); showToast('Đã chuyển về bài trước'); },
            volume(amount) { targetVolume = Math.max(0, Math.min(1, targetVolume + amount)); holidayMusic.volume = targetVolume; storage.set('volume', targetVolume); showToast(`Âm lượng ${Math.round(targetVolume * 100)}%`); }
        };

        renderAudioTracks();
        syncAudioPlayer();

        greetingForm.addEventListener('submit', event => {
            event.preventDefault();
            const name = guestNameInput.value.trim();
            if (!name) { guestNameInput.focus(); return; }
            storage.set('name', name);

            const greeting = `Merry Christmas! 🎄❤️ Chúc ${name} có một mùa Giáng sinh thật an lành, ấm áp và tràn ngập niềm vui. Mong rằng những điều tốt đẹp nhất sẽ đến với bạn, mọi dự định đều thuận lợi và luôn có những người tuyệt vời đồng hành trên chặng đường phía trước. Giáng sinh vui vẻ nhé!`;
            if (personalGreetingBody) personalGreetingBody.textContent = greeting;
            personalGreeting.hidden = false;
            setGreetingCollapsed(false);
            syncGreetingHint();

            welcomeScreen.classList.add('is-leaving');
            document.body.classList.add('greeting-started');
            audioPlayer.hidden = false;
            greetingSubmitted = true;

            if (audioTracks[currentTrackIndex]) {
                holidayMusic.src = trackUrl(audioTracks[currentTrackIndex].file);
                holidayMusic.load();
                setProgressUI(0);
            }
            setupAnalyser();
            holidayMusic.play().then(() => { holidayMusic.volume = .02; queueFrame(); }).catch(() => { syncAudioPlayer(); showToast('Nhạc chưa phát được, hãy chạm nút phát'); });
            syncAudioBarHeight();
            startScene();

            setTimeout(() => { welcomeScreen.hidden = true; }, 420);
            setTimeout(() => cv.focus({ preventScroll: true }), 460);
            setTimeout(() => document.body.classList.remove('greeting-started'), 800);
        });

        fetch('assets/audio/playlist.json')
            .then(response => response.ok ? response.json() : Promise.reject())
            .then(list => {
                if (!Array.isArray(list)) return;
                const tracks = list.filter(track => track && typeof track.file === 'string' && formatFor(track.file))
                    .map(track => ({ title: String(track.title || track.file.replace(/\.[^.]+$/, '')), file: track.file }));
                if (!tracks.length) return;
                const selected = audioTracks[currentTrackIndex]?.file;
                audioTracks = tracks;
                const preservedIndex = audioTracks.findIndex(track => track.file === selected);
                currentTrackIndex = preservedIndex >= 0 ? preservedIndex : Math.min(currentTrackIndex, audioTracks.length - 1);
                renderAudioTracks();
                syncAudioPlayer();
                if (audioTracks[currentTrackIndex].file !== selected && greetingSubmitted) {
                    holidayMusic.src = trackUrl(audioTracks[currentTrackIndex].file);
                    holidayMusic.load();
                    setProgressUI(0);
                    holidayMusic.play().catch(() => syncAudioPlayer());
                }
            })
            .catch(() => {});
    }

    // Cực quang nền độ phân giải thấp để tạo chiều sâu mà không che cây thông.
    const auroraCanvas = document.getElementById('aurora');
    const auroraCtx = auroraCanvas && auroraCanvas.getContext('2d');
    function resizeAurora() {
        if (!auroraCanvas || !auroraCtx) return;
        const viewport = window.visualViewport;
        const width = viewport ? viewport.width : document.documentElement.clientWidth;
        const height = viewport ? viewport.height : document.documentElement.clientHeight;
        auroraCanvas.width = Math.max(1, Math.ceil(width * 0.55));
        auroraCanvas.height = Math.max(1, Math.ceil(height * 0.55));
    }
    function drawAurora(ts) {
        if (!auroraCtx) return;
        const w = auroraCanvas.width, h = auroraCanvas.height;
        auroraCtx.clearRect(0, 0, w, h);
        auroraCtx.save();
        auroraCtx.globalCompositeOperation = 'screen';
        const t = reduced ? 0 : ts * 0.00018;
        for (let b = 0; b < AURORA_BANDS.length; b++) {
            const band = AURORA_BANDS[b], mid = h * band.y;
            const grad = auroraCtx.createLinearGradient(0, mid - h * band.amp * 2, 0, mid + h * band.amp * 2.4);
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(0.5, band.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            auroraCtx.fillStyle = grad;
            auroraCtx.beginPath();
            auroraCtx.moveTo(0, h);
            for (let x = 0; x <= w; x += 12) {
                const nx = x / w;
                const y = mid + Math.sin(nx * band.freq * Math.PI + t * (1 + b * 0.3) + angle * .08) * h * band.amp
                    + Math.cos(nx * 5 - t * 1.4 + angle * .12) * h * band.amp * 0.28;
                auroraCtx.lineTo(x, y);
            }
            auroraCtx.lineTo(w, h);
            auroraCtx.closePath();
            auroraCtx.fill();
        }
        auroraCtx.restore();
    }

    // Pháo hoa thưa, tự xuất hiện như một phần của khung cảnh.
    function scheduleAmbientFirework() {
        if (reduced) return;
        setTimeout(() => {
            if (showFireworks && !document.hidden && !paused && scene) {
                const topFloor = Math.max(viewportH * 0.16, (scene.ascii?.bottomPx || 70) + 18);
                const maxY = Math.max(topFloor + 20, viewportH * 0.36);
                launch(viewportW * (0.18 + Math.random() * 0.64), topFloor + Math.random() * (maxY - topFloor));
                queueFrame();
            }
            scheduleAmbientFirework();
        }, 5200 + Math.random() * 5200);
    }

    function frame(now) {
        frameId = 0;
        if (!sceneStarted || document.hidden) return;
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        const easing = 1 - Math.exp(-dt * 7);
        zoom += (zoomTarget - zoom) * easing;
        angle += (targetAngle - angle) * easing;
        pitch += (targetPitch - pitch) * easing;
        if (!dragging && !reduced) {
            targetAngle += velocityX * .68; targetPitch = Math.max(.06, Math.min(.62, targetPitch + velocityY * .68));
            velocityX *= .88; velocityY *= .88;
        }
        if (!paused) {
            if (!reduced && scene) {
                if (meteorLife > 0) { meteorX += meteorVX * dt; meteorY += meteorVY * dt; meteorLife -= dt; }
                else if ((meteorWait -= dt) <= 0) {
                    const topRow = (scene.ascii?.bottomRow || 8) + 2;
                    meteorX = scene.W * (.16 + Math.random() * .68);
                    meteorY = Math.min(scene.H * .28, topRow + Math.random() * Math.max(4, scene.H * .14));
                    meteorVX = Math.max(10, scene.W * .18); meteorVY = Math.max(3, scene.H * .045);
                    meteorLife = .85; meteorWait = 14 + Math.random() * 18;
                }
            }
            if (!starBurstDone && clock < STAR_AT && clock + dt >= STAR_AT && scene) {
                const starRow = scene.oy - STAR_Y * Math.cos(pitch) * scene.S;
                burst(scene.W / 2, starRow, FW_COLORS[1]); starBurstDone = true;
            }
            clock += dt;
            updateFw(dt);
            if (!dragging) {
                const spin = dt * (reduced ? .035 : .19);
                angle += spin;
                targetAngle += spin;
            }
            audioFrameUpdate(dt);
        }
        render(clock, angle, dt * 24);
        if (!paused && !reduced) {
            fpsSmooth += (1 / Math.max(.001, dt) - fpsSmooth) * .055;
            const maxDpr = Math.min(window.devicePixelRatio || 1, 2);
            if (now - qualityChangedAt > 8000 && fpsSmooth < 38 && dpr > 1) {
                dpr = Math.max(1, dpr - .25); qualityChangedAt = now;
                cv.width = Math.round(viewportW * dpr); cv.height = Math.round(viewportH * dpr);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = fs + 'px ' + FAMILY; ctx.textBaseline = 'top';
            } else if (now - qualityChangedAt > 12000 && fpsSmooth > 56 && dpr < maxDpr) {
                dpr = Math.min(maxDpr, dpr + .1); qualityChangedAt = now;
                cv.width = Math.round(viewportW * dpr); cv.height = Math.round(viewportH * dpr);
                ctx.setTransform(dpr, 0, 0, dpr, 0, 0); ctx.font = fs + 'px ' + FAMILY; ctx.textBaseline = 'top';
            }
        }
        if (!paused || Math.abs(zoomTarget - zoom) > .002 || Math.abs(targetAngle - angle) > .002 || Math.abs(targetPitch - pitch) > .002 || Math.abs(velocityX) > .0005 || Math.abs(velocityY) > .0005) queueFrame();
        if (!paused && !reduced && now - lastAurora > 34) { drawAurora(now); lastAurora = now; }
    }

    function startScene() {
        if (!sceneStarted) {
            sceneStarted = true;
            last = performance.now();
            layout();
            resizeAurora();
            if (reduced) drawAurora(0); else lastAurora = 0;
            scheduleAmbientFirework();
            if (storage.get('hint') !== '1') {
                setTimeout(() => {
                    if (sceneStarted && !document.hidden) {
                        if (isCoarsePointer()) {
                            showToast('Kéo xoay · Chạm pháo hoa · Hai ngón thu phóng', 3400);
                        } else {
                            showToast('Nhấn ? để xem thao tác', 2600);
                        }
                        storage.set('hint', '1');
                    }
                }, 4000);
            }
        }
        document.body.classList.remove('awaiting-name');
        document.body.classList.add('scene-visible');
        queueFrame();
    }

    document.addEventListener('visibilitychange', () => {
        if (document.hidden) { if (frameId) cancelAnimationFrame(frameId); frameId = 0; }
        else { last = performance.now(); queueFrame(); if (reduced) drawAurora(0); }
    });

    if (shortcutCard) shortcutCard.addEventListener('keydown', e => {
        if (e.key !== 'Tab') return;
        const items = shortcutCard.querySelectorAll('button');
        if (!items.length) return;
        if (e.shiftKey && document.activeElement === items[0]) { e.preventDefault(); items[items.length - 1].focus(); }
        else if (!e.shiftKey && document.activeElement === items[items.length - 1]) { e.preventDefault(); items[0].focus(); }
    });

    app.scene = { start: startScene, toast: showToast, queueFrame };
    app.audio = audioActions;
})();
