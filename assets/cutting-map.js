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
    updateRemoveButtons();
    calculate();
  }

  initialize();
})();
