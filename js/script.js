/* Cây thông Noel ASCII 3D (Bản nâng cấp HD + Realistic Lighting)
   - Lưới ký tự mật độ cao theo cả chiều ngang & chiều dọc
   - Chiếu sáng Blinn-Phong + Wrap Diffuse + Hemisphere AO + Fresnel Rim + Z-Fog
   - Ánh sáng động từ ngôi sao đỉnh & từng bóng LED hắt lên tán lá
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

    const atFol = (y, a) => 2.5 + (Math.max(y, 2.8) - 2.8) / 17.4 * 6.2 + (((a % TAU) + TAU) % TAU) / TAU * 0.3;

    // ---------------------------------------------------------------- layout (lưới HD)
    let fs, cw, chh, ASPECT, cols, rows, offx, dpr, scene, CH, CO, ZB;

    function layout() {
        // Use the visible viewport (mobile browser chrome can change its size) and cap DPR on phones.
        const viewport = window.visualViewport;
        const vw = Math.max(1, Math.round(viewport ? viewport.width : document.documentElement.clientWidth));
        const vh = Math.max(1, Math.round(viewport ? viewport.height : document.documentElement.clientHeight));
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

        scene = build(cols, rows);
        CH = new Array(cols * rows);
        CO = new Array(cols * rows);
        ZB = new Float32Array(cols * rows);
    }

    // ---------------------------------------------------------------- dựng cảnh chi tiết cao
    function build(W, H) {
        const rand = mulberry32(11);
        const R = (a, b) => a + rand() * (b - a);
        const pick = s => s[Math.floor(rand() * s.length)];
        // Fit vertically first, then compress the horizontal projection on portrait screens.
        // This keeps the tree tall and centered instead of shrinking it to the phone's narrow width.
        const fitY = Math.max(0.3, (H - 10) / 29.6);
        const fitX = Math.max(0.3, (W / 2 - 3) / (GR * ASPECT * 1.15));
        const S = Math.min(fitY, 4.4);
        const horizontalScale = Math.min(1, fitX / S);
        const sc = { W, H, S, horizontalScale, cx: W / 2, oy: H - 4 - Math.round(4.4 * S), srows: H - 3, strand: [], snow: [], sky: [] };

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
                const trunkAO = 0.45 + 0.55 * Math.max(0, 1 - y / 4.2); // càng sát tán dưới càng tối
                for (let k = 0; k < n; k++) {
                    const a = TAU * k / n;
                    const groove = Math.sin(a * 7 + y * 2.1) + 0.45 * Math.cos(a * 13 - y * 3.5);
                    const rad = taper * (1 + 0.055 * groove);
                    // Pháp tuyến nghiêng theo rãnh vỏ cây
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

                    // Tạo nhánh lớn + nhánh phụ + răng kim thông
                    const lobe = amp * Math.cos(8 * a + phase)
                               + amp * 0.46 * Math.cos(15 * a - phase * 1.3)
                               + amp * 0.20 * Math.cos(23 * a + phase * 0.7);
                    // Đạo hàm d(lobe)/da để xoay pháp tuyến chính xác theo sườn cành
                    const dLobe = -8 * amp * Math.sin(8 * a + phase)
                                - 15 * amp * 0.46 * Math.sin(15 * a - phase * 1.3);
                    const ridge = Math.sin(y * 6.4 + a * 3.8 + phase);

                    const radialJitter = R(-0.14, 0.12);
                    const r = r0 * (1 + lobe) + radialJitter + 0.08 * ridge;
                    // Cành ngoài hơi rủ xuống theo trọng lực
                    const droop = (1 - t) * (0.28 + 0.35 * Math.max(0, lobe / (amp || 1))) * (r / (Rb || 1));
                    const py = y - droop;

                    // Pháp tuyến 3D chân thực theo sườn nhánh
                    const tangTilt = Math.max(-0.65, Math.min(0.65, dLobe * 0.42));
                    const [nx, ny, nz] = norm(
                        ca + sa * tangTilt + R(-0.18, 0.18),
                        (Rb / h) * 0.85 + 0.42 * ridge + 0.18 * (lobe / (amp || 1)) + R(-0.12, 0.12),
                        sa - ca * tangTilt + R(-0.18, 0.18)
                    );

                    // Ambient Occlusion: phần trên bị tầng kế tiếp che + hốc kẽ cành + điểm thụt sâu vào trong
                    let ao = 0.76 + 0.24 * (lobe / (amp * 1.66 || 1));
                    if (ti < TIERS.length - 1 && t > 0.56) {
                        ao *= 1 - ((t - 0.56) / 0.44) * 0.62;
                    }
                    if (radialJitter < -0.04) ao *= 0.78;
                    ao = Math.max(0.24, Math.min(1.0, ao));

                    // Phối màu xanh thông 3 lớp + tuyết chỉ đọng ở mặt trên đầu cành đón trời
                    const isSnowTip = (ny > 0.52 && lobe > amp * 0.18 && (ti === TIERS.length - 1 || t < 0.62) && rand() < 0.11);
                    let rgb, spec = 0.18, shine = 1, rim = 0.34, rampId = Math.floor(rand() * 4);
                    if (isSnowTip) {
                        rgb = [232, 240, 255];
                        spec = 0.45; shine = 2; rim = 0.45; rampId = 7;
                    } else if (lobe > amp * 0.52 || ridge > 0.58) {
                        rgb = [106, 238, 102]; // đọt xanh non ngoài cùng
                        spec = 0.24; rim = 0.44;
                    } else if (lobe < -amp * 0.32 || ridge < -0.45) {
                        rgb = [26, 148, 70];   // xanh lục sâu trong kẽ cành
                        spec = 0.10; rim = 0.20;
                    } else {
                        rgb = [46, 206, 78];   // xanh thông chủ đạo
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
                    // Càng gần đáy hộp quà càng có AO nhẹ tiếp đất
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
            sc.on = new Uint8Array(sc.nBulbs);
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
                for (let j = 0; j < bulbs.length; j++) {
                    const b = bulbs[j];
                    const dyb = p.y - b.y;
                    if (dyb > 2.5 || dyb < -2.5) continue;
                    const dxb = p.x - b.x, dzb = p.z - b.z;
                    const d2 = dxb * dxb + dyb * dyb + dzb * dzb;
                    if (d2 < bestD2) { bestD2 = d2; bestB = b.bi; }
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
            const depth = rand(); // 0 = xa, 1 = gần
            const vy = (0.12 + depth * 0.58) * snowScale;
            sc.snow.push({
                x: R(0, W), y: R(0, sc.srows), vy, depth, ph: R(0, TAU),
                g: depth > 0.78 ? pick('*o+@') : depth > 0.42 ? pick('+x*') : pick('.,`')
            });
        }
        // Sao trời lấp lánh
        for (let i = 0, ns = Math.floor(W * sc.srows / 120); i < ns; i++)
            sc.sky.push({ i: Math.floor(R(0, sc.srows)) * W + Math.floor(R(0, W)), ph: R(0, TAU), g: pick('.+*.') });

        return sc;
    }

    // ---------------------------------------------------------------- vẽ 1 khung hình
    let pitch = 0.28, zoom = 1.0, manualLedMode = -1;

    function render(t, ang, dtf) {
        const { W, H, S, horizontalScale, cx, oy, srows, P, strand, nBulbs, bulbAt, on, bcolIdx, sdirs, snow, sky } = scene;
        const Sz = S * zoom, k = ASPECT * Sz * horizontalScale;
        const c = Math.cos(ang), s = Math.sin(ang);
        const CP = Math.cos(pitch), SP = Math.sin(pitch);
        const f = Math.floor(t * 24);

        CH.fill(' '); CO.fill(null); ZB.fill(-1e9);

        // 1. Cập nhật trạng thái LED trước để dùng chiếu sáng hắt lên lá thông
        const mode = manualLedMode >= 0 ? manualLedMode : (t < 9 ? 0 : Math.floor((t - 9) / 8) % 3);
        for (let b = 0; b < nBulbs; b++) {
            if (mode === 0) {
                on[b] = (((b - f * 0.45) % 18) + 18) % 18 < 7 ? 1 : 0;
                bcolIdx[b] = (Math.floor(b / 6) + Math.floor(f / 36)) % LED_RGB.length;
            } else if (mode === 1) {
                on[b] = 1;
                bcolIdx[b] = (((Math.floor(b / 2 - f / 5)) % LED_RGB.length) + LED_RGB.length) % LED_RGB.length;
            } else {
                on[b] = (b * 7 + Math.floor(f / 6)) % 4 < 2 ? 1 : 0;
                bcolIdx[b] = (b * 3 + Math.floor(f / 24)) % LED_RGB.length;
            }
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
            if (nb >= 0 && on[nb] && t >= bulbAt[nb]) {
                const nw = NEARW[q];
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

            if (cr > 255) cr = 255; else if (cr < 0) cr = 0;
            if (cg > 255) cg = 255; else if (cg < 0) cg = 0;
            if (cb > 255) cb = 255; else if (cb < 0) cb = 0;

            ZB[i] = zz;
            if (t - atq < 0.26) {
                CH[i] = '*'; CO[i] = '#f2fff3';
            } else {
                // Chọn ký tự ASCII theo độ sáng kết hợp cường độ màu (giúp xanh/đỏ đậm vẫn dùng đủ dải ký tự)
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
                    const halo = rgbCol((rgb[0] * 0.72) | 0, (rgb[1] * 0.72) | 0, (rgb[2] * 0.72) | 0);
                    for (const [dx, dy] of [[-1, 0], [1, 0], [0, -1], [0, 1]]) {
                        const tx = sx + dx, ty = sy + dy;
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
        const near = [];
        for (let q = 0; q < snow.length; q++) {
            const p = snow[q];
            const sx = (((p.x | 0) % W) + W) % W, sy = p.y | 0;
            if (sy >= 0 && sy < srows) {
                const i = sy * W + sx;
                if (p.depth > 0.78) near.push(i, p.g);
                else if (CO[i] === null || (CH[i] === '.' && CO[i] === SKY[0])) {
                    CH[i] = p.g; CO[i] = p.depth > 0.42 ? '#c4cee8' : '#7381a6';
                }
            }
            if (!paused) {
                p.y += p.vy * dtf;
                p.x += (Math.sin(t * 1.5 + p.ph) * 0.26 + 0.05) * dtf;
                if (p.y >= srows) { p.y = -Math.random() * 4; p.x = Math.random() * W; }
            }
        }
        for (let q = 0; q < near.length; q += 2) { CH[near[q]] = near[q + 1]; CO[near[q]] = '#f4f8ff'; }

        // 7. Pháo hoa & chữ chúc mừng
        drawFw(W, srows);

        // 8. Vẽ ra canvas theo từng cụm cùng màu
        ctx.clearRect(0, 0, cv.width, cv.height);
        for (let r = 0; r < H; r++) {
            const rowOff = r * W;
            let col = null, run = '', start = 0;
            const flush = () => { if (col && run) { ctx.fillStyle = col; ctx.fillText(run, offx + start * cw, r * chh); } };
            for (let q = 0; q < W; q++) {
                const cc = CO[rowOff + q];
                if (cc !== col) { flush(); col = cc; start = q; run = ''; }
                run += CH[rowOff + q];
            }
            flush();
        }
    }

    // ---------------------------------------------------------------- pháo hoa (scale theo lưới HD)
    const FW_COLORS = [[255, 80, 80], [255, 215, 72], [90, 224, 255], [255, 92, 220], [120, 255, 128], [176, 124, 255], [255, 152, 62], [255, 255, 255]];
    const rockets = [], sparks = [];
    const rnd = (a, b) => a + Math.random() * (b - a);
    const pickC = () => FW_COLORS[Math.floor(Math.random() * FW_COLORS.length)];

    function launch(px, py) {
        if (!scene) return;
        const x = (px - offx) / cw, y = Math.min(py / chh, scene.srows - 2), y0 = scene.H - 4;
        rockets.push({ x, y: y0, y0, ty: y, t: 0, dur: Math.min(0.9, Math.max(0.3, 0.3 + (y0 - y) * 0.008)), c: pickC() });
    }
    function burst(x, y, c) {
        const sc = scene ? Math.max(0.9, scene.srows / 68) : 1;
        const type = Math.floor(Math.random() * 3), n = type === 1 ? 76 : 120, c2 = pickC();
        for (let i = 0; i < n; i++) {
            const a = type === 1 ? TAU * i / n : Math.random() * TAU;
            const sp = (type === 1 ? 17 : type === 2 ? rnd(8, 22) : rnd(3, 26) * Math.random() + 4) * sc;
            sparks.push({ x, y, vx: Math.cos(a) * sp * ASPECT, vy: Math.sin(a) * sp, life: 0, max: type === 2 ? rnd(1.6, 2.6) : rnd(1.0, 1.9), g: (type === 2 ? 14 : 8) * sc, c: i % 3 ? c : c2 });
        }
        for (let i = 0; i < 12; i++) sparks.push({ x, y, vx: rnd(-5, 5) * sc, vy: rnd(-4, 4) * sc, life: 0, max: 0.35, g: 0, c: [255, 255, 255], flash: 1 });
    }
    function updateFw(dt) {
        const sc = scene ? Math.max(0.9, scene.srows / 68) : 1;
        for (let i = rockets.length - 1; i >= 0; i--) {
            const r = rockets[i];
            r.t += dt;
            const p = Math.min(1, r.t / r.dur), e = 1 - (1 - p) * (1 - p);
            r.y = r.y0 + (r.ty - r.y0) * e;
            sparks.push({ x: r.x, y: r.y, vx: rnd(-3, 3) * sc, vy: rnd(2, 7) * sc, life: 0, max: 0.45, g: 4 * sc, c: [255, 200, 120] });
            if (p >= 1) { burst(r.x, r.y, r.c); rockets.splice(i, 1); }
        }
        const drag = Math.pow(0.1, dt);
        for (let i = sparks.length - 1; i >= 0; i--) {
            const q = sparks[i];
            q.life += dt;
            if (q.life >= q.max) { sparks.splice(i, 1); continue; }
            q.vx *= drag; q.vy = q.vy * drag + q.g * dt;
            q.x += q.vx * dt; q.y += q.vy * dt;
        }
        if (sparks.length > 3200) sparks.splice(0, sparks.length - 3200);
    }
    function drawFw(W, srows) {
        for (let idx = 0; idx < sparks.length; idx++) {
            const q = sparks[idx];
            const x = (q.x + 0.5) | 0, y = (q.y + 0.5) | 0;
            if (x < 0 || x >= W || y < 0 || y >= srows) continue;
            const fr = 1 - q.life / q.max, i = y * W + x;
            CH[i] = q.flash ? '@' : fr > 0.7 ? '@' : fr > 0.45 ? '*' : fr > 0.25 ? '+' : fr > 0.1 ? '.' : ',';
            CO[i] = 'rgba(' + q.c + ',' + (Math.ceil((0.3 + 0.7 * fr) * 4) / 4) + ')';
            if (Math.random() < 0.06) { CH[i] = '*'; CO[i] = '#ffffff'; }
        }
        for (let idx = 0; idx < rockets.length; idx++) {
            const r = rockets[idx];
            const x = (r.x + 0.5) | 0, y = (r.y + 0.5) | 0;
            if (x >= 0 && x < W && y >= 0 && y < srows) { CH[y * W + x] = '|'; CO[y * W + x] = '#fff2c4'; }
        }
    }

    // ---------------------------------------------------------------- điều khiển 3D mở rộng
    let paused = false, angle = 0, last = performance.now(), clock = 0;
    let dragging = false, lastX = 0, lastY = 0, downX = 0, downY = 0;

    addEventListener('keydown', e => {
        if (e.code === 'Space') { e.preventDefault(); paused = !paused; }
        else if (e.key === 'f' || e.key === 'F') {
            if (document.fullscreenElement) document.exitFullscreen();
            else document.documentElement.requestFullscreen && document.documentElement.requestFullscreen();
        } else if (e.key === 'r' || e.key === 'R') { clock = 0; paused = false; }
        else if (e.key === 'l' || e.key === 'L') {
            // Chuyển vòng: Tự động (-1) -> Chế độ 0 -> 1 -> 2
            manualLedMode = manualLedMode >= 2 ? -1 : manualLedMode + 1;
        }
    });

    cv.addEventListener('pointerdown', e => {
        dragging = true; lastX = downX = e.clientX; lastY = downY = e.clientY;
        cv.classList.add('dragging'); cv.setPointerCapture(e.pointerId);
    });
    cv.addEventListener('pointermove', e => {
        if (!dragging) return;
        angle += (e.clientX - lastX) * 0.011;
        pitch = Math.max(0.06, Math.min(0.62, pitch + (e.clientY - lastY) * 0.005));
        lastX = e.clientX; lastY = e.clientY;
    });
    const endDrag = e => {
        if (dragging && e.type === 'pointerup' && Math.hypot(e.clientX - downX, e.clientY - downY) < 8) launch(e.clientX, e.clientY);
        dragging = false; cv.classList.remove('dragging');
    };
    cv.addEventListener('pointerup', endDrag);
    cv.addEventListener('pointercancel', endDrag);

    // Cuộn chuột để phóng to / thu nhỏ cây thông
    cv.addEventListener('wheel', e => {
        e.preventDefault();
        zoom = Math.max(0.7, Math.min(1.6, zoom * (e.deltaY > 0 ? 0.94 : 1.06)));
    }, { passive: false });

    let resizeTimer;
    const scheduleLayout = () => {
        clearTimeout(resizeTimer);
        resizeTimer = setTimeout(() => { layout(); resizeAurora(); }, 120);
    };
    addEventListener('resize', scheduleLayout);
    addEventListener('orientationchange', scheduleLayout);
    window.visualViewport?.addEventListener('resize', scheduleLayout);

    // Trình phát nhạc và danh sách lấy từ manifest trong assets/audio.
    const holidayMusic = document.getElementById('holiday-music');
    const audioPlayer = document.getElementById('audio-player');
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
    const fallbackTracks = [
        { title: 'Last Christmas', file: 'last-christmas.m4a' },
        { title: 'sound', file: 'sound.mp3' }
    ];
    let audioTracks = fallbackTracks;
    let currentTrackIndex = 0;

    if (holidayMusic && audioPlayer) {
        holidayMusic.volume = 0.42;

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
            currentTrackIndex = index;
            const track = audioTracks[index];
            holidayMusic.src = `assets/audio/${encodeURIComponent(track.file)}`;
            holidayMusic.load();
            renderAudioTracks();
            syncAudioPlayer();
            try { await holidayMusic.play(); } catch (_) { syncAudioPlayer(); }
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
                row.setAttribute('role', 'option');
                row.setAttribute('aria-selected', String(index === currentTrackIndex));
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
        };

        audioToggle.addEventListener('click', () => {
            if (holidayMusic.paused || holidayMusic.ended) {
                holidayMusic.play().catch(() => {});
            } else {
                holidayMusic.pause();
            }
        });
        audioListToggle.addEventListener('click', () => {
            audioPlaylist.hidden = !audioPlaylist.hidden;
            audioListToggle.setAttribute('aria-expanded', String(!audioPlaylist.hidden));
        });
        document.addEventListener('pointerdown', event => {
            if (!audioPlayer.contains(event.target)) closeAudioList();
        });
        document.addEventListener('keydown', event => {
            if (event.key === 'Escape') closeAudioList();
        });
        holidayMusic.addEventListener('play', syncAudioPlayer);
        holidayMusic.addEventListener('pause', syncAudioPlayer);
        holidayMusic.addEventListener('ended', syncAudioPlayer);
        holidayMusic.addEventListener('error', syncAudioPlayer);

        renderAudioTracks();
        if (audioTracks[currentTrackIndex]) {
            holidayMusic.src = `assets/audio/${encodeURIComponent(audioTracks[currentTrackIndex].file)}`;
            holidayMusic.load();
        }
        syncAudioPlayer();

        greetingForm.addEventListener('submit', event => {
            event.preventDefault();
            const name = guestNameInput.value.trim();
            if (!name) { guestNameInput.focus(); return; }

            personalGreeting.textContent = `Giáng sinh an lành, ${name}!`;
            personalGreeting.hidden = false;
            welcomeScreen.classList.add('is-leaving');
            document.body.classList.add('greeting-started');
            audioPlayer.hidden = false;

            setTimeout(() => { welcomeScreen.hidden = true; }, 420);
            setTimeout(() => {
                personalGreeting.hidden = true;
                document.body.classList.remove('greeting-started');
            }, 6200);

            holidayMusic.play().catch(() => syncAudioPlayer());
        });

        fetch('assets/audio/playlist.json')
            .then(response => response.ok ? response.json() : Promise.reject())
            .then(list => {
                if (!Array.isArray(list)) return;
                const tracks = list.filter(track => track && typeof track.file === 'string' && formatFor(track.file))
                    .map(track => ({ title: String(track.title || track.file.replace(/\.[^.]+$/, '')), file: track.file }));
                if (!tracks.length) return;
                const selected = audioTracks[currentTrackIndex]?.file;
                const wasPlaying = !holidayMusic.paused && !holidayMusic.ended;
                audioTracks = tracks;
                const preservedIndex = audioTracks.findIndex(track => track.file === selected);
                currentTrackIndex = preservedIndex >= 0 ? preservedIndex : 0;
                renderAudioTracks();
                syncAudioPlayer();
                if (audioTracks[currentTrackIndex].file !== selected) {
                    holidayMusic.src = `assets/audio/${encodeURIComponent(audioTracks[currentTrackIndex].file)}`;
                    holidayMusic.load();
                    if (wasPlaying) holidayMusic.play().catch(() => syncAudioPlayer());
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
        const bands = [
            { y: 0.21, amp: 0.075, freq: 2.0, color: 'rgba(62, 232, 173, .18)' },
            { y: 0.30, amp: 0.060, freq: 2.8, color: 'rgba(73, 133, 255, .16)' },
            { y: 0.17, amp: 0.048, freq: 1.6, color: 'rgba(174, 100, 255, .13)' }
        ];
        for (let b = 0; b < bands.length; b++) {
            const band = bands[b], mid = h * band.y;
            const grad = auroraCtx.createLinearGradient(0, mid - h * band.amp * 2, 0, mid + h * band.amp * 2.4);
            grad.addColorStop(0, 'rgba(0,0,0,0)');
            grad.addColorStop(0.5, band.color);
            grad.addColorStop(1, 'rgba(0,0,0,0)');
            auroraCtx.fillStyle = grad;
            auroraCtx.beginPath();
            auroraCtx.moveTo(0, h);
            for (let x = 0; x <= w; x += 12) {
                const nx = x / w;
                const y = mid + Math.sin(nx * band.freq * Math.PI + t * (1 + b * 0.3)) * h * band.amp
                    + Math.cos(nx * 5 - t * 1.4) * h * band.amp * 0.28;
                auroraCtx.lineTo(x, y);
            }
            auroraCtx.lineTo(w, h);
            auroraCtx.closePath();
            auroraCtx.fill();
        }
        auroraCtx.restore();
        if (!reduced) requestAnimationFrame(drawAurora);
    }
    resizeAurora();
    if (reduced) drawAurora(0); else requestAnimationFrame(drawAurora);

    // Pháo hoa thưa, tự xuất hiện như một phần của khung cảnh.
    function scheduleAmbientFirework() {
        if (reduced) return;
        setTimeout(() => {
            if (!document.hidden && !paused) {
                launch(innerWidth * (0.18 + Math.random() * 0.64), innerHeight * (0.15 + Math.random() * 0.34));
            }
            scheduleAmbientFirework();
        }, 5200 + Math.random() * 5200);
    }
    scheduleAmbientFirework();

    function frame(now) {
        const dt = Math.min(0.1, (now - last) / 1000);
        last = now;
        if (!paused) {
            clock += dt;
            updateFw(dt);
            // Xoay chậm rãi (~17.5 giây/vòng) để ngắm rõ chi tiết lá & ánh sáng
            if (!dragging) angle += dt * (reduced ? 0.1 : 0.36);
        }
        render(clock, angle, dt * 24);
        requestAnimationFrame(frame);
    }

    layout();
    requestAnimationFrame(frame);
})();
