// Калькулятор визуального раскроя фанеры и плит.
// Полочный (shelf) гильотинный алгоритм с учётом пропила и опиловки.
(function () {
  "use strict";

  const PRESETS = {
    "2800x2070": { width: 2800, length: 2070 },
    "2750x1830": { width: 2750, length: 1830 },
    "2440x1830": { width: 2440, length: 1830 },
    "1525x1525": { width: 1525, length: 1525 }
  };

  // Варианты крепежа корпуса для карты технологической присадки.
  const FASTENERS = {
    "confirmat-dowel": {
      name: "Конфирмат 7×50 + деревянный шкант 8×30 мм",
      hint: "Классическая усиленная стяжка: в торец горизонта — сквозное Ø5×40 под конфирмат " +
        "и глухое Ø8×16 под шкант; в пласть стоевой — Ø7 с зенковкой и глухое Ø8×14."
    },
    "minifix-dowel": {
      name: "Эксцентриковая стяжка (Минификс Ø15) + шкант 8×30 мм",
      hint: "Скрытый крепёж без сквозных отверстий на видимых боковинах: отверстие Ø15 под " +
        "эксцентрик и глухое отверстие под шкант 8×30 мм."
    },
    "confirmat-only": {
      name: "Только конфирмат 7×50 мм",
      hint: "Стяжка без шкантов: только сквозное Ø5×40 в торце горизонта и Ø7 с зенковкой " +
        "в пласти стоевой. Шканты не сверлятся."
    }
  };

  const numberFormat2 = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2
  });
  const intFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });

  const presetSelect = document.getElementById("sheet-preset");
  const customSize = document.getElementById("custom-size");
  const sheetWidthInput = document.getElementById("sheet-width");
  const sheetLengthInput = document.getElementById("sheet-length");
  const kerfInput = document.getElementById("kerf");
  const trimInput = document.getElementById("trim");

  const modeRadios = document.querySelectorAll('input[name="material-mode"]');
  const modeOptions = document.querySelectorAll("[data-mode-option]");
  const modeHint = document.getElementById("material-mode-hint");

  const detailsBody = document.getElementById("details-body");
  const rowTemplate = document.getElementById("row-template");
  const addRowButton = document.getElementById("add-row");

  const sheetsOutput = document.getElementById("sheets-count");
  const kimOutput = document.getElementById("kim-value");
  const kimNote = document.getElementById("kim-note");
  const cutOutput = document.getElementById("cut-length");
  const piecesOutput = document.getElementById("pieces-count");
  const calcStatus = document.getElementById("calc-status");

  const mapOutput = document.getElementById("map-output");
  const printButton = document.getElementById("print-map");

  const boringOutput = document.getElementById("boring-output");
  const boringThickness = document.getElementById("boring-thickness");
  const fastenerRadios = document.querySelectorAll('input[name="fastener"]');
  const fastenerOptions = document.querySelectorAll("[data-fastener-option]");
  const fastenerHint = document.getElementById("fastener-hint");

  const boringShelves = document.getElementById("boring-shelves");
  const boringDrawers = document.getElementById("boring-drawers");
  const boringFacades = document.getElementById("boring-facades");
  const boringFacadeType = document.getElementById("boring-facade-type");
  const assemblyGuide = document.getElementById("assembly-guide");

  let lastMap = null;

  function toNumber(value, fallback) {
    const parsed = parseFloat(String(value).replace(",", "."));
    return Number.isFinite(parsed) ? parsed : fallback;
  }

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function readClamped(input, min, max, fallback) {
    return clamp(toNumber(input.value, fallback), min, max);
  }

  // Приведение к диапазону min/max выполняется только по событию blur.
  // Во время ввода поле не изменяется, чтобы пользователь мог стирать число.
  function clampInputToRange(input) {
    const min = input.min !== "" ? parseFloat(input.min) : -Infinity;
    const max = input.max !== "" ? parseFloat(input.max) : Infinity;
    const value = toNumber(input.value, NaN);

    if (!Number.isFinite(value)) {
      input.value = min !== -Infinity ? String(min) : "";
      return;
    }

    input.value = String(clamp(value, min, max));
  }

  function escapeHtml(value) {
    return String(value)
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;")
      .replace(/"/g, "&quot;");
  }

  function getMode() {
    const checked = document.querySelector('input[name="material-mode"]:checked');
    return checked && checked.value === "plain" ? "plain" : "textured";
  }

  function getSheet() {
    if (presetSelect.value === "custom") {
      return {
        width: readClamped(sheetWidthInput, 100, 20000, 2800),
        length: readClamped(sheetLengthInput, 100, 20000, 2070)
      };
    }

    return PRESETS[presetSelect.value] || PRESETS["2800x2070"];
  }

  function getRows() {
    return Array.from(detailsBody.querySelectorAll(".detail-row")).map((row) => ({
      name: row.querySelector(".detail-name").value.trim() || "Деталь",
      length: readClamped(row.querySelector(".detail-length"), 0, 20000, 0),
      width: readClamped(row.querySelector(".detail-width"), 0, 20000, 0),
      qty: Math.floor(readClamped(row.querySelector(".detail-qty"), 0, 500, 0)),
      rotatable: row.querySelector(".detail-rotate").checked
    })).filter((row) => row.length > 0 && row.width > 0 && row.qty > 0);
  }

  // Полочный раскрой: лист разбивается на горизонтальные полосы (полки).
  // Такой раскрой гильотинный: сначала режем лист поперёк на полосы, затем полосу на детали.
  function packSheets(sheetWidth, sheetLength, trim, kerf, pieces) {
    const usableWidth = sheetWidth - 2 * trim;
    const usableLength = sheetLength - 2 * trim;
    const sheets = [];
    let current = null;

    function orientationsOf(piece) {
      const list = [{ width: piece.width, height: piece.height, rotated: false }];
      if (piece.rotatable && piece.width !== piece.height) {
        list.push({ width: piece.height, height: piece.width, rotated: true });
      }
      return list.filter((o) => o.width <= usableWidth && o.height <= usableLength);
    }

    function openSheet() {
      current = { shelves: [], usedLength: 0, parts: [] };
      sheets.push(current);
    }

    function placeOnShelf(piece, orientation, shelf) {
      const part = {
        name: piece.name,
        x: trim + shelf.usedWidth,
        y: trim + shelf.y,
        width: orientation.width,
        height: orientation.height,
        rotated: orientation.rotated,
        labelLength: piece.labelLength,
        labelWidth: piece.labelWidth
      };
      current.parts.push(part);
      shelf.parts.push(part);
      shelf.usedWidth += orientation.width + kerf;
    }

    pieces.forEach((piece) => {
      const orientations = orientationsOf(piece);

      if (orientations.length === 0) {
        piece.fits = false;
        return;
      }

      let placed = false;

      while (!placed) {
        if (!current) {
          openSheet();
        }

        // 1. Ищем подходящую полосу на текущем листе.
        for (let i = 0; i < current.shelves.length; i += 1) {
          const shelf = current.shelves[i];
          const fitting = orientations
            .filter((o) => o.height <= shelf.height + 0.001 && shelf.usedWidth + o.width <= usableWidth + 0.001)
            .sort((a, b) => a.width - b.width);

          if (fitting.length > 0) {
            placeOnShelf(piece, fitting[fitting.length - 1], shelf);
            placed = true;
            break;
          }
        }

        if (placed) {
          break;
        }

        // 2. Открываем новую полосу: ориентация с минимальной высотой экономит длину листа.
        const candidates = orientations.slice().sort((a, b) => a.height - b.height || a.width - b.width);
        const candidate = candidates.filter((o) => current.usedLength + o.height <= usableLength + 0.001)[0];

        if (candidate) {
          const shelf = { y: current.usedLength, height: candidate.height, usedWidth: 0, parts: [] };
          current.shelves.push(shelf);
          current.usedLength += candidate.height + kerf;
          placeOnShelf(piece, candidate, shelf);
          placed = true;
          break;
        }

        // 3. На этом листе место кончилось — открываем следующий.
        if (current.parts.length === 0) {
          piece.fits = false;
          placed = true;
          break;
        }

        current = null;
      }
    });

    return { sheets: sheets, usableWidth: usableWidth, usableLength: usableLength };
  }

  function buildMap() {
    const sheet = getSheet();
    const kerf = readClamped(kerfInput, 0, 30, 4);
    const trim = readClamped(trimInput, 0, 200, 10);
    const rows = getRows();
    const mode = getMode();
    const textured = mode === "textured";

    const pieces = [];
    rows.forEach((row) => {
      // На текстурированном листе длина детали идёт вдоль волокон (по оси Y),
      // поворот разрешён только по галочке. На однотонном — поворот всегда доступен.
      const rotatable = textured ? row.rotatable : true;

      for (let i = 0; i < row.qty; i += 1) {
        pieces.push({
          name: row.name,
          width: textured ? row.width : row.length,
          height: textured ? row.length : row.width,
          labelLength: row.length,
          labelWidth: row.width,
          rotatable: rotatable
        });
      }
    });

    // Крупные детали раскладываем первыми — полосы получаются убывающей высоты.
    pieces.sort((a, b) => Math.max(b.width, b.height) - Math.max(a.width, a.height));

    const packed = packSheets(sheet.width, sheet.length, trim, kerf, pieces);
    const sheets = packed.sheets;

    let partsArea = 0;
    let cutLength = 0;

    sheets.forEach((sheetPack) => {
      sheetPack.parts.forEach((part) => {
        partsArea += part.width * part.height;
      });

      sheetPack.shelves.forEach((shelf) => {
        if (shelf.parts.length === 0) {
          return;
        }
        cutLength += packed.usableWidth;
        cutLength += Math.max(shelf.parts.length - 1, 0) * shelf.height;
      });
    });

    const fullSheetArea = sheet.width * sheet.length;
    const kim = sheets.length > 0 && fullSheetArea > 0
      ? (partsArea / (sheets.length * fullSheetArea)) * 100
      : 0;

    const notFitting = pieces.filter((piece) => piece.fits === false);

    return {
      sheet: sheet,
      kerf: kerf,
      trim: trim,
      rows: rows,
      sheets: sheets,
      usableWidth: packed.usableWidth,
      usableLength: packed.usableLength,
      partsArea: partsArea,
      cutLength: cutLength,
      kim: kim,
      notFitting: notFitting,
      piecesCount: pieces.length,
      mode: mode,
      textured: textured
    };
  }

  function renderMap(map) {
    if (map.sheets.length === 0) {
      mapOutput.innerHTML = '<p class="map-empty">Добавьте детали — схема раскроя появится автоматически.</p>';
      return;
    }

    const maxSide = Math.max(map.sheet.width, map.sheet.length);
    const stroke = maxSide / 450;
    const dash = maxSide / 90;
    const fontSize = maxSide / 46;
    const smallFont = fontSize * 0.82;

    function grainArrow(part, cx, cy) {
      const shortSide = Math.min(part.width, part.height);
      if (shortSide < fontSize * 2.2) {
        return "";
      }

      const len = Math.min(shortSide * 0.42, maxSide * 0.05);
      const head = Math.max(len * 0.55, stroke * 3);
      const lineWidth = stroke * 1.4;
      const horizontal = part.rotated;

      if (horizontal) {
        return '<line class="cutting-grain-line" x1="' + (cx - len) + '" y1="' + cy +
          '" x2="' + (cx + len - head * 0.4) + '" y2="' + cy +
          '" stroke-width="' + lineWidth + '"></line>' +
          '<polygon class="cutting-grain-head" points="' +
          (cx + len) + "," + cy + " " +
          (cx + len - head) + "," + (cy - head * 0.55) + " " +
          (cx + len - head) + "," + (cy + head * 0.55) + '"></polygon>';
      }

      return '<line class="cutting-grain-line" x1="' + cx + '" y1="' + (cy - len) +
        '" x2="' + cx + '" y2="' + (cy + len - head * 0.4) +
        '" stroke-width="' + lineWidth + '"></line>' +
        '<polygon class="cutting-grain-head" points="' +
        cx + "," + (cy + len) + " " +
        (cx - head * 0.55) + "," + (cy + len - head) + " " +
        (cx + head * 0.55) + "," + (cy + len - head) + '"></polygon>';
    }

    mapOutput.innerHTML = map.sheets.map((sheetPack, index) => {
      const patternId = "cutting-hatch-" + (index + 1);
      const grainPatternId = "cutting-grain-" + (index + 1);
      const cell = maxSide / 34;
      const grainStep = maxSide / 55;
      const hatch = '<pattern id="' + patternId + '" width="' + cell + '" height="' + cell +
        '" patternUnits="userSpaceOnUse" patternTransform="rotate(45)">' +
        '<rect width="' + cell + '" height="' + cell + '" fill="#fbfcfd"></rect>' +
        '<line x1="0" y1="0" x2="0" y2="' + cell + '" stroke="#dbe3ea" stroke-width="' + stroke + '"></line>' +
        "</pattern>";
      // Тонкие вертикальные линии = направление волокон вдоль длины листа.
      const grainPattern = map.textured
        ? '<pattern id="' + grainPatternId + '" width="' + grainStep + '" height="10"' +
          ' patternUnits="userSpaceOnUse">' +
          '<line x1="0" y1="0" x2="0" y2="10" stroke="#dbe7f0" stroke-width="' + stroke + '"></line>' +
          "</pattern>"
        : "";

      const parts = sheetPack.parts.map((part) => {
        const cx = part.x + part.width / 2;
        const cy = part.y + part.height / 2;
        const label = part.name.length > 18 ? part.name.slice(0, 17) + "…" : part.name;
        const showLabel = part.width > fontSize * 5 && part.height > fontSize * 3;
        const text = showLabel
          ? '<text class="cutting-label" x="' + cx + '" y="' + (cy - smallFont * 0.15) +
            '" text-anchor="middle" font-size="' + smallFont + '">' + escapeHtml(label) + "</text>" +
            '<text class="cutting-dim" x="' + cx + '" y="' + (cy + fontSize * 0.95) +
            '" text-anchor="middle" font-size="' + smallFont + '">' +
            intFormat.format(part.labelLength) + "×" + intFormat.format(part.labelWidth) +
            (part.rotated ? " ↻" : "") + "</text>"
          : "";
        const arrow = map.textured ? grainArrow(part, cx, cy) : "";

        return '<g><rect class="cutting-part" x="' + part.x + '" y="' + part.y +
          '" width="' + part.width + '" height="' + part.height +
          '" stroke-width="' + stroke * 1.6 + '"></rect>' + arrow + text + "</g>";
      }).join("");

      const sheetArea = sheetPack.parts.reduce((sum, part) => sum + part.width * part.height, 0);
      const usableArea = map.usableWidth * map.usableLength;
      const usedPercent = usableArea > 0 ? (sheetArea / usableArea) * 100 : 0;

      return '<section class="panel cutting-sheet">' +
        '<h3 class="cutting-sheet__title">Лист ' + (index + 1) +
        ' <span>' + intFormat.format(sheetPack.parts.length) + " дет. · занято " +
        numberFormat2.format(usedPercent) + " % рабочей площади</span></h3>" +
        '<svg viewBox="0 0 ' + map.sheet.width + " " + map.sheet.length +
        '" role="img" aria-label="Схема раскроя листа ' + (index + 1) +
        (map.textured ? ", текстура вдоль длины листа" : ", без текстуры") + '">' +
        "<defs>" + hatch + grainPattern + "</defs>" +
        '<rect x="0" y="0" width="' + map.sheet.width + '" height="' + map.sheet.length +
        '" fill="url(#' + patternId + ')" stroke="#8fa4b5" stroke-width="' + stroke * 2 + '"></rect>' +
        (map.textured
          ? '<rect x="0" y="0" width="' + map.sheet.width + '" height="' + map.sheet.length +
            '" fill="url(#' + grainPatternId + ')"></rect>'
          : "") +
        '<rect x="' + map.trim + '" y="' + map.trim + '" width="' + map.usableWidth +
        '" height="' + map.usableLength +
        '" fill="none" stroke="#9fb4c6" stroke-width="' + stroke +
        '" stroke-dasharray="' + dash + " " + dash * 0.7 + '"></rect>' +
        parts +
        "</svg>" +
        '<p class="cutting-sheet__meta">' +
        intFormat.format(map.sheet.width) + " × " + intFormat.format(map.sheet.length) +
        " мм · опиловка " + numberFormat2.format(map.trim).replace(/,00$/, "") +
        " мм · пропил " + numberFormat2.format(map.kerf).replace(/,00$/, "") +
        " мм · " + (map.textured ? "текстура вдоль длины ↓" : "без текстуры") + "</p>" +
        "</section>";
    }).join("");
  }

  // ---------- Карта технологической присадки ----------

  // Размерная линия по горизонтали: засечки, линия и подпись по центру.
  function dimH(x1, x2, y, label, fontSize) {
    const tick = 4;
    return '<line class="scheme-dim" x1="' + x1 + '" y1="' + (y - tick) + '" x2="' + x1 + '" y2="' + (y + tick) + '"></line>' +
      '<line class="scheme-dim" x1="' + x2 + '" y1="' + (y - tick) + '" x2="' + x2 + '" y2="' + (y + tick) + '"></line>' +
      '<line class="scheme-dim" x1="' + x1 + '" y1="' + y + '" x2="' + x2 + '" y2="' + y + '"></line>' +
      '<text class="scheme-text scheme-text--muted" x="' + ((x1 + x2) / 2) + '" y="' + (y - 5) +
      '" text-anchor="middle" font-size="' + fontSize + '">' + label + "</text>";
  }

  // Размерная линия по вертикали: засечки, линия и подпись справа от линии.
  function dimV(x, y1, y2, label, fontSize) {
    const tick = 4;
    return '<line class="scheme-dim" x1="' + (x - tick) + '" y1="' + y1 + '" x2="' + (x + tick) + '" y2="' + y1 + '"></line>' +
      '<line class="scheme-dim" x1="' + (x - tick) + '" y1="' + y2 + '" x2="' + (x + tick) + '" y2="' + y2 + '"></line>' +
      '<line class="scheme-dim" x1="' + x + '" y1="' + y1 + '" x2="' + x + '" y2="' + y2 + '"></line>' +
      '<text class="scheme-text scheme-text--muted" x="' + (x + 6) + '" y="' + ((y1 + y2) / 2 + 4) +
      '" text-anchor="start" font-size="' + fontSize + '">' + label + "</text>";
  }

  // Крестик самореза/евровинта.
  function screwMark(cx, cy, size) {
    return '<line class="scheme-screw" x1="' + (cx - size) + '" y1="' + cy + '" x2="' + (cx + size) + '" y2="' + cy + '"></line>' +
      '<line class="scheme-screw" x1="' + cx + '" y1="' + (cy - size) + '" x2="' + cx + '" y2="' + (cy + size) + '"></line>';
  }

  function boringCard(title, sub, svg, meta) {
    return '<article class="boring-card">' +
      '<h3 class="boring-card__title">' + title + "<span>" + sub + "</span></h3>" +
      svg +
      '<p class="boring-card__meta">' + meta + "</p>" +
      "</article>";
  }

  function getFastener() {
    const checked = document.querySelector('input[name="fastener"]:checked');
    return FASTENERS[checked && checked.value] ? checked.value : "confirmat-dowel";
  }

  // Торец горизонта/полки: конфират + шкант по системе 32, отступ 37 мм от краёв.
  function boringCardShelfEnd(key, thickness) {
    const fs = 13;
    const x0 = 60;
    const x1 = 460;
    const y0 = 90;
    const cy = y0 + thickness / 2;
    const hasDowel = key !== "confirmat-only";
    const isMinifix = key === "minifix-dowel";

    // Пары отверстий: 37 мм от переднего и заднего края, внутри пары — 32 мм.
    const mainR = isMinifix ? 7.5 : 2.5; // радиус Ø15 / Ø5
    const pairs = [
      { main: x0 + 37, dowel: x0 + 37 + 32 },
      { main: x1 - 37, dowel: x1 - 37 - 32 }
    ];

    let holes = "";
    pairs.forEach((pair) => {
      holes += '<circle class="scheme-hole" cx="' + pair.main + '" cy="' + cy + '" r="' + mainR + '"></circle>';
      if (hasDowel) {
        holes += '<circle class="scheme-hole scheme-hole--blind" cx="' + pair.dowel + '" cy="' + cy + '" r="4"></circle>';
      }
    });

    const mainLabel = isMinifix ? "Ø15 — отверстие под эксцентрик" : "Ø5×40 — сквозное под конфирмат";
    const dowelLabel = isMinifix ? "Ø8×30 — глухое под шкант" : "Ø8×16 — глухое под шкант";

    let dims = dimH(x0, pairs[0].main, 70, "37", fs) + dimH(pairs[0].main, pairs[0].dowel, 70, "32", fs) +
      dimH(pairs[1].dowel, pairs[1].main, 70, "32", fs) + dimH(pairs[1].main, x1, 70, "37", fs);

    let labels =
      '<line class="scheme-axis" x1="' + pairs[0].main + '" y1="46" x2="' + pairs[0].main + '" y2="' + (cy - mainR - 2) + '"></line>' +
      '<text class="scheme-text scheme-text--muted" x="' + pairs[0].main + '" y="40" text-anchor="middle" font-size="' + fs + '">' + mainLabel + "</text>" +
      '<line class="scheme-axis" x1="' + pairs[1].main + '" y1="46" x2="' + pairs[1].main + '" y2="' + (cy - mainR - 2) + '"></line>' +
      '<text class="scheme-text scheme-text--muted" x="' + pairs[1].main + '" y="40" text-anchor="middle" font-size="' + fs + '">' + mainLabel + "</text>";

    if (hasDowel) {
      labels +=
        '<line class="scheme-axis" x1="' + pairs[0].dowel + '" y1="' + (cy + 6) + '" x2="' + pairs[0].dowel + '" y2="186"></line>' +
        '<text class="scheme-text scheme-text--muted" x="' + pairs[0].dowel + '" y="202" text-anchor="middle" font-size="' + fs + '">' + dowelLabel + "</text>" +
        '<line class="scheme-axis" x1="' + pairs[1].dowel + '" y1="' + (cy + 6) + '" x2="' + pairs[1].dowel + '" y2="186"></line>' +
        '<text class="scheme-text scheme-text--muted" x="' + pairs[1].dowel + '" y="202" text-anchor="middle" font-size="' + fs + '">' + dowelLabel + "</text>";
    }

    const svg = '<svg viewBox="0 0 520 214" role="img" aria-label="Схема сверловки торца горизонта/полки">' +
      '<rect class="scheme-box" x="' + x0 + '" y="' + y0 + '" width="400" height="' + thickness + '"></rect>' +
      holes + dims + labels +
      '<text class="scheme-text scheme-text--muted" x="20" y="' + (y0 + thickness / 2 + 4) + '" text-anchor="middle" font-size="' + fs + '" transform="rotate(-90 20 ' + (y0 + thickness / 2) + ')">торец</text>' +
      "</svg>";

    return boringCard("Торец горизонта / полки", "вид на торец, система 32 мм", svg,
      FASTENERS[key].name + " · ЛДСП " + thickness + " мм");
  }

  // Пласть стоевой: Ø7 с зенковкой (отступ 8/9 мм от торца) + глухое Ø8×14 под шкант.
  function boringCardUprightFace(key, thickness) {
    const fs = 12;
    const x0 = 100;
    const w = 140;
    const y0 = 40;
    const h = 560;
    const cx = x0 + w / 2;
    const endOff = thickness / 2; // 8 мм для плиты 16, 9 мм для плиты 18
    const hasDowel = key !== "confirmat-only";
    const isMinifix = key === "minifix-dowel";

    const yTop = y0 + endOff;
    const yBottom = y0 + h - endOff;
    const yDowelTop = yTop + 32;
    const yDowelBottom = yBottom - 32;

    let holes = "";
    [yTop, yBottom].forEach((y) => {
      if (isMinifix) {
        holes += '<circle class="scheme-hole" cx="' + cx + '" cy="' + y + '" r="7.5"></circle>';
      } else {
        // Зенковка под шляпку конфирмата: внешний контур + сквозное отверстие.
        holes += '<circle class="scheme-hole" cx="' + cx + '" cy="' + y + '" r="6.5"></circle>' +
          '<circle class="scheme-hinge-dot" cx="' + cx + '" cy="' + y + '" r="3"></circle>';
      }
    });

    if (hasDowel) {
      [yDowelTop, yDowelBottom].forEach((y) => {
        holes += '<circle class="scheme-hole scheme-hole--blind" cx="' + cx + '" cy="' + y + '" r="4"></circle>';
      });
    }

    let dims = dimV(262, y0, yTop, endOff + " мм от торца", fs) +
      dimV(262, yTop, yDowelTop, "32", fs);

    let labels =
      '<text class="scheme-text scheme-text--muted" x="' + (x0 - 8) + '" y="' + (yTop - 6) + '" text-anchor="end" font-size="' + fs + '">' +
      (isMinifix ? "Ø15 — под эксцентрик" : "Ø7 с зенковкой") + "</text>" +
      '<text class="scheme-text scheme-text--muted" x="' + (x0 - 8) + '" y="' + (yBottom + 14) + '" text-anchor="end" font-size="' + fs + '">' +
      (isMinifix ? "Ø15 — под эксцентрик" : "Ø7 с зенковкой") + "</text>";

    if (hasDowel) {
      labels +=
        '<text class="scheme-text scheme-text--muted" x="' + (x0 - 8) + '" y="' + (yDowelTop + 4) + '" text-anchor="end" font-size="' + fs + '">Ø8×14 — шкант</text>' +
        '<text class="scheme-text scheme-text--muted" x="' + (x0 - 8) + '" y="' + (yDowelBottom + 4) + '" text-anchor="end" font-size="' + fs + '">Ø8×14 — шкант</text>';
    }

    if (isMinifix) {
      labels += '<text class="scheme-text scheme-text--muted" x="' + cx + '" y="' + (y0 + h + 24) + '" text-anchor="middle" font-size="' + fs + '">без сквозных отверстий на видимой части</text>';
    }

    const svg = '<svg viewBox="0 0 340 640" role="img" aria-label="Схема сверловки пласти стоевой">' +
      '<rect class="scheme-box" x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '"></rect>' +
      holes + dims + labels +
      "</svg>";

    return boringCard("Пласть стоевой", "вид спереди, отступ от торца " + endOff + " мм", svg,
      FASTENERS[key].name + " · ЛДСП " + thickness + " мм");
  }

  // Разметка под евровинты Ø6.3×13 для ответных планок петель и направляющих.
  function boringCardEuroScrews() {
    const fs = 12;
    const x0 = 50;
    const y0 = 50;
    const w = 240;
    const h = 150;
    const hy = y0 + 37; // 37 мм от переднего края корпуса
    const hx = x0 + w / 2;

    const svg = '<svg viewBox="0 0 340 250" role="img" aria-label="Разметка под евровинты">' +
      '<rect class="scheme-box" x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '"></rect>' +
      '<circle class="scheme-hole scheme-hole--blind" cx="' + (hx - 16) + '" cy="' + hy + '" r="2.5"></circle>' +
      '<circle class="scheme-hole scheme-hole--blind" cx="' + (hx + 16) + '" cy="' + hy + '" r="2.5"></circle>' +
      dimV(306, y0, hy, "37", fs) +
      dimH(hx - 16, hx + 16, hy + 26, "32", fs) +
      '<text class="scheme-text scheme-text--muted" x="' + hx + '" y="' + (y0 - 8) + '" text-anchor="middle" font-size="' + fs + '">передний край корпуса</text>' +
      '<text class="scheme-text scheme-text--muted" x="' + hx + '" y="' + (y0 + h - 24) + '" text-anchor="middle" font-size="' + fs + '">Ø5×11 — глухие под евровинт Ø6.3×13</text>' +
      '<text class="scheme-text scheme-text--muted" x="' + hx + '" y="' + (y0 + h - 8) + '" text-anchor="middle" font-size="' + fs + '">ответные планки петель, направляющие ящиков</text>' +
      "</svg>";

    return boringCard("Евровинты Ø6.3×13", "парные глухие отверстия, шаг 32 мм", svg,
      "Глухие Ø5 мм глубиной 11 мм, 37 мм от переднего края корпуса");
  }

  // Фасад: фрезеровка чашки под петлю Ø35×12,5 мм + разметка саморезов.
  function boringCardFacade() {
    const fs = 13;
    const x0 = 40;
    const y0 = 40;
    const w = 400;
    const h = 620;
    const cupR = 17.5; // Ø35 мм
    const cupX = x0 + 22; // центр чашки 21,5–22,5 мм от края
    const cupYTop = y0 + 100; // 80–100 мм от верха, принято 100
    const cupYBottom = y0 + h - 100;

    function cupGroup(cy) {
      return '<circle class="scheme-hole--cup" cx="' + cupX + '" cy="' + cy + '" r="' + cupR + '"></circle>' +
        screwMark(cupX - 22.5, cy, 3) + screwMark(cupX + 22.5, cy, 3) +
        '<line class="scheme-axis" x1="' + (cupX - cupR) + '" y1="' + cy + '" x2="' + (cupX + cupR) + '" y2="' + cy + '"></line>';
    }

    const svg = '<svg viewBox="0 0 480 720" role="img" aria-label="Разметка чашки петли на фасаде">' +
      '<rect class="scheme-box" x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '"></rect>' +
      cupGroup(cupYTop) + cupGroup(cupYBottom) +
      dimH(x0, cupX, 26, "21,5–22,5", fs) +
      dimV(26, y0, cupYTop, "80–100", fs) +
      dimV(26, cupYBottom, y0 + h, "80–100", fs) +
      '<text class="scheme-text scheme-text--muted" x="' + (cupX + 40) + '" y="' + (cupYTop - 24) + '" text-anchor="middle" font-size="' + fs + '">чашка Ø35, глубина 12,5 мм</text>' +
      '<text class="scheme-text scheme-text--muted" x="' + (cupX + 40) + '" y="' + (cupYBottom + 34) + '" text-anchor="middle" font-size="' + fs + '">саморезы 4×16 (щека петли)</text>' +
      '<text class="scheme-text scheme-text--muted" x="' + (x0 + w / 2) + '" y="' + (y0 + h / 2) + '" text-anchor="middle" font-size="' + fs + '" transform="rotate(-90 ' + (x0 + w / 2) + ' ' + (y0 + h / 2) + ')">фасад</text>' +
      "</svg>";

    return boringCard("Фасад — чашка под петлю", "фрезеровка Ø35×12,5 мм", svg,
      "Центр чашки 21,5–22,5 мм от края, 80–100 мм от верха/низа; разметка саморезов щеки петли");
  }

  // Задняя стенка ХДФ 4 мм: паз 4×10 мм с отступом 16 мм от заднего края.
  function boringCardBackGroove() {
    const fs = 13;
    const x0 = 30;
    const y0 = 30;
    const w = 500;
    const h = 340;
    const grooveY = y0 + h - 16 - 4; // отступ 16 мм от заднего края, ширина паза 4 мм

    const svg = '<svg viewBox="0 0 560 430" role="img" aria-label="Паз под заднюю стенку ХДФ">' +
      '<rect class="scheme-box" x="' + x0 + '" y="' + y0 + '" width="' + w + '" height="' + h + '"></rect>' +
      '<rect class="scheme-groove" x="' + x0 + '" y="' + grooveY + '" width="' + w + '" height="4"></rect>' +
      dimV(546, y0 + h, grooveY + 4, "16", fs) +
      '<text class="scheme-text scheme-text--muted" x="' + (x0 + w / 2) + '" y="' + (grooveY - 12) + '" text-anchor="middle" font-size="' + fs + '">паз 4×10 мм (ширина × глубина)</text>' +
      '<text class="scheme-text scheme-text--muted" x="' + (x0 + w / 2) + '" y="' + (y0 + h + 28) + '" text-anchor="middle" font-size="' + fs + '">задний край детали</text>' +
      "</svg>";

    return boringCard("Задняя стенка ХДФ 4 мм", "паз в торце детали", svg,
      "Паз 4×10 мм с отступом 16 мм от заднего края — под листовую заднюю стенку корпуса");
  }

  function syncFastener() {
    const key = getFastener();
    fastenerOptions.forEach((option) => {
      const input = option.querySelector("input");
      option.classList.toggle("is-active", Boolean(input && input.checked));
    });
    if (fastenerHint) {
      fastenerHint.textContent = FASTENERS[key].hint;
    }
    renderBoring();
    renderAssemblyGuide();
  }

  function renderBoring() {
    if (!boringOutput) {
      return;
    }

    const key = getFastener();
    const thickness = readClamped(boringThickness, 16, 18, 16);

    boringOutput.innerHTML = [
      boringCardShelfEnd(key, thickness),
      boringCardUprightFace(key, thickness),
      boringCardEuroScrews(),
      boringCardFacade(),
      boringCardBackGroove()
    ].join("");
  }

  // Чек-лист «Пошаговая инструкция по сборке изделия» по параметрам присадки.
  function renderAssemblyGuide() {
    if (!assemblyGuide || !window.AssemblyGuide) {
      return;
    }

    window.AssemblyGuide.render(assemblyGuide, {
      modules: 1,
      thickness: readClamped(boringThickness, 16, 18, 16),
      tie: getFastener(),
      shelves: readClamped(boringShelves, 0, 30, 2),
      drawers: readClamped(boringDrawers, 0, 20, 0),
      facades: readClamped(boringFacades, 0, 50, 2),
      facadeType: boringFacadeType ? boringFacadeType.value : "swing",
      back: "groove"
    });
  }

  function calculate() {
    const map = buildMap();
    lastMap = map;

    sheetsOutput.textContent = intFormat.format(map.sheets.length) + " шт.";
    kimOutput.textContent = numberFormat2.format(map.kim) + " %";
    cutOutput.textContent = numberFormat2.format(map.cutLength / 1000) + " м";
    piecesOutput.textContent = intFormat.format(map.partsCount) + " шт.";
    kimNote.textContent = "от полной площади " + intFormat.format(map.sheet.width) +
      "×" + intFormat.format(map.sheet.length) + " мм";

    if (map.notFitting.length > 0) {
      const names = map.notFitting.slice(0, 4).map((piece) => piece.name + " " +
        intFormat.format(piece.labelLength) + "×" + intFormat.format(piece.labelWidth)).join(", ");
      calcStatus.className = "status status--warn";
      calcStatus.textContent = "Не помещаются на лист: " + names +
        (map.notFitting.length > 4 ? "…" : "") + ". Уменьшите деталь или включите поворот.";
    } else if (map.sheets.length > 0) {
      calcStatus.className = "status";
      calcStatus.textContent = "Раскладка построена: " + intFormat.format(map.sheets.length) +
        " лист(ов), " + (map.textured
          ? "текстура вдоль длины листа, поворот запрещён."
          : "без текстуры, поворот для экономии разрешён.");
    } else {
      calcStatus.className = "status status--warn";
      calcStatus.textContent = "Нет деталей для раскроя — добавьте строку в таблицу.";
    }

    renderMap(map);

    return map;
  }

  function applyModeToRow(row) {
    const checkbox = row.querySelector(".detail-rotate");
    if (!checkbox) {
      return;
    }
    checkbox.disabled = getMode() === "plain";
    checkbox.title = checkbox.disabled ? "На однотонном листе поворот включён всегда" : "";
  }

  function syncMode(shouldRecalculate) {
    const mode = getMode();

    modeOptions.forEach((option) => {
      const input = option.querySelector("input");
      option.classList.toggle("is-active", Boolean(input && input.checked));
    });

    if (modeHint) {
      modeHint.textContent = mode === "plain"
        ? "Поворот деталей разрешён автоматически: алгоритм разворачивает их на 90°, если так на лист влезает больше деталей."
        : "Текстура идёт строго вдоль длины листа. Поворот на 90° запрещён, чтобы рисунок на всех стенках и фасадах шёл в одном направлении.";
    }

    detailsBody.querySelectorAll(".detail-row").forEach(applyModeToRow);

    if (shouldRecalculate !== false) {
      calculate();
    }
  }

  function updateRemoveButtons() {
    const rows = detailsBody.querySelectorAll(".detail-row");
    rows.forEach((row) => {
      const button = row.querySelector(".btn-remove");
      if (button) {
        button.disabled = rows.length <= 1;
      }
    });
  }

  function addRow(data, shouldRecalculate) {
    const fragment = rowTemplate.content.cloneNode(true);
    const row = fragment.querySelector("tr");

    row.querySelector(".detail-name").value = data && data.name ? data.name : "";
    row.querySelector(".detail-length").value = data && data.length ? data.length : 800;
    row.querySelector(".detail-width").value = data && data.width ? data.width : 400;
    row.querySelector(".detail-qty").value = data && data.qty ? data.qty : 1;
    row.querySelector(".detail-rotate").checked = data ? data.rotatable !== false : true;

    detailsBody.appendChild(fragment);
    applyModeToRow(row);
    updateRemoveButtons();

    if (shouldRecalculate !== false) {
      calculate();
    }
  }

  function syncCustomVisibility(shouldRecalculate) {
    const isCustom = presetSelect.value === "custom";
    customSize.classList.toggle("is-visible", isCustom);

    if (!isCustom && PRESETS[presetSelect.value]) {
      const preset = PRESETS[presetSelect.value];
      sheetWidthInput.value = String(preset.width);
      sheetLengthInput.value = String(preset.length);
    }

    if (shouldRecalculate !== false) {
      calculate();
    }
  }

  function initialize() {
    if (!detailsBody || !rowTemplate) {
      return;
    }

    presetSelect.addEventListener("change", () => {
      syncCustomVisibility();
    });

    modeRadios.forEach((radio) => {
      radio.addEventListener("change", () => syncMode());
    });

    fastenerRadios.forEach((radio) => {
      radio.addEventListener("change", () => syncFastener());
    });

    if (boringThickness) {
      boringThickness.addEventListener("change", () => {
        renderBoring();
        renderAssemblyGuide();
      });
    }

    [boringShelves, boringDrawers, boringFacades].forEach((input) => {
      if (input) {
        input.addEventListener("input", renderAssemblyGuide);
      }
    });

    if (boringFacadeType) {
      boringFacadeType.addEventListener("change", renderAssemblyGuide);
    }

    document.addEventListener("input", (event) => {
      if (event.target instanceof HTMLInputElement && event.target.type === "number") {
        calculate();
      }
    });

    document.addEventListener("change", (event) => {
      if (event.target !== presetSelect) {
        calculate();
      }
    });

    document.addEventListener("focusout", (event) => {
      const input = event.target;
      if (!(input instanceof HTMLInputElement) || input.type !== "number") {
        return;
      }
      clampInputToRange(input);
      calculate();
    });

    detailsBody.addEventListener("click", (event) => {
      const button = event.target.closest(".btn-remove");
      if (!button) {
        return;
      }

      const rows = detailsBody.querySelectorAll(".detail-row");
      if (rows.length <= 1) {
        return;
      }

      button.closest(".detail-row").remove();
      updateRemoveButtons();
      calculate();
    });

    addRowButton.addEventListener("click", () => {
      addRow({ name: "", length: 800, width: 400, qty: 1, rotatable: getMode() === "plain" });
    });

    printButton.addEventListener("click", () => {
      calculate();
      window.print();
    });

    addRow({ name: "Боковина", length: 720, width: 580, qty: 2, rotatable: false }, false);
    addRow({ name: "Полка", length: 760, width: 280, qty: 4, rotatable: false }, false);
    addRow({ name: "Дно ящика", length: 640, width: 400, qty: 2, rotatable: true }, false);
    addRow({ name: "Задняя стенка", length: 800, width: 500, qty: 1, rotatable: false }, false);

    syncCustomVisibility(false);
    syncMode(false);
    syncFastener();
    updateRemoveButtons();
    calculate();
  }

  initialize();
})();
