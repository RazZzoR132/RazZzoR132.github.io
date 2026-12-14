// Полная ведомость материалов на пристрой или дом.
(function () {
  "use strict";

  const PACK_VOLUME = 0.36; // м³ в пачке утеплителя.
  const FILM_ROLL = 70; // м² в рулоне плёнки.
  const FILM_RESERVE = 1.15; // запас 15 % на нахлёсты.
  const FILM_ROLL_WIDTH = 1.5; // м, ширина рулона плёнки для оценки стыков.
  const TAPE_ROLL = 25; // м в ролике скотча.
  const MESH_ROLL = 15; // м² в рулоне оцинкованной сетки (1 × 15 м).
  const MESH_RESERVE = 1.1; // нахлёст 10 %.
  const VENT_STEP = 0.6; // м, шаг обрешётки вентзазора.
  const CROSS_PIECE = 0.6; // м, длина перемычки.
  const CROSS_AREA = 1.2; // м² пола или потолка на одну перемычку.
  const SCREW_KG = 0.05; // кг, масса одного конструкционного самореза.
  const HEADER_PIECES = 2; // доски на один хедер.
  const HEADER_LENGTH = 1.2; // м, длина хедера над проёмом.
  const OPENING_STEP = 3; // м стены на один проём (оценка для хедеров).

  const intFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  const decimalFormat = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3
  });
  const oneFormat = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 2
  });

  const modeOptions = Array.from(document.querySelectorAll("[data-mode-option]"));
  const techOptions = Array.from(document.querySelectorAll("[data-tech-option]"));
  const jointBlock = document.getElementById("joint-block");
  const jointBlock2 = document.getElementById("joint-block-2");
  const frameTechField = document.getElementById("frame-tech-field");

  const inputs = {
    length: document.getElementById("building-length"),
    width: document.getElementById("building-width"),
    height: document.getElementById("wall-height"),
    joint: document.getElementById("joint-length"),
    dampSeam: document.getElementById("damp-seam"),
    stick: document.getElementById("stick-length"),
    sillWaste: document.getElementById("sill-waste"),
    joistWaste: document.getElementById("joist-waste"),
    wallWaste: document.getElementById("wall-waste"),
    beamWaste: document.getElementById("beam-waste"),
    crossWaste: document.getElementById("cross-waste"),
    sillTh: document.getElementById("sill-th"),
    sillW: document.getElementById("sill-w"),
    joistTh: document.getElementById("joist-th"),
    joistW: document.getElementById("joist-w"),
    joistStep: document.getElementById("joist-step"),
    wallTh: document.getElementById("wall-th"),
    wallW: document.getElementById("wall-w"),
    studStep: document.getElementById("stud-step"),
    beamTh: document.getElementById("beam-th"),
    beamW: document.getElementById("beam-w"),
    beamStep: document.getElementById("beam-step"),
    crossTh: document.getElementById("cross-th"),
    crossW: document.getElementById("cross-w"),
    insFloor: document.getElementById("ins-floor-th"),
    insWall: document.getElementById("ins-wall-th"),
    insCeiling: document.getElementById("ins-ceiling-th")
  };

  const materialSelect = document.getElementById("wall-material");

  const totalLumberOutput = document.getElementById("total-lumber");
  const totalSticksOutput = document.getElementById("total-sticks");
  const insulationTotalOutput = document.getElementById("insulation-total");
  const insulationPacksOutput = document.getElementById("insulation-packs");
  const vaporTotalOutput = document.getElementById("vapor-total");
  const membraneTotalOutput = document.getElementById("membrane-total");
  const meshTotalOutput = document.getElementById("mesh-total");
  const fastenersTotalOutput = document.getElementById("fasteners-total");
  const recommendationOutput = document.getElementById("bom-recommendation");

  const tableBody = document.getElementById("bom-body");
  const tableTotal = document.getElementById("bom-foot-total");

  const copyButton = document.getElementById("copy-estimate");
  const toast = document.getElementById("toast");

  let toastTimer = null;
  let lastResult = null;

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

  function getMode() {
    const checked = document.querySelector('input[name="build-mode"]:checked');
    return checked && checked.value === "extension" ? "extension" : "house";
  }

  function getFrameTech() {
    const checked = document.querySelector('input[name="frame-tech"]:checked');
    return checked && checked.value === "canadian" ? "canadian" : "finnish";
  }

  function syncMode(shouldRecalculate) {
    const mode = getMode();
    const isFrame = materialSelect.value === "frame";

    modeOptions.forEach((option) => {
      const input = option.querySelector("input");
      option.classList.toggle("is-active", Boolean(input && input.checked));
    });

    jointBlock.hidden = mode !== "extension";
    if (jointBlock2) {
      jointBlock2.hidden = mode !== "extension";
    }

    if (frameTechField) {
      frameTechField.hidden = !isFrame;
    }

    techOptions.forEach((option) => {
      const input = option.querySelector("input");
      option.classList.toggle("is-active", Boolean(input && input.checked));
    });

    if (shouldRecalculate !== false) {
      calculate();
    }
  }

  // Сечение из двух полей (толщина × ширина в мм) в м².
  function sectionArea(thMm, wMm) {
    return thMm * wMm / 1000000;
  }

  function ceil(value) {
    return Math.ceil(value - 1e-9);
  }

  function collectTimber() {
    const mode = getMode();
    const material = materialSelect.value;
    const tech = getFrameTech();
    const length = readClamped(inputs.length, 1, 30, 6);
    const width = readClamped(inputs.width, 1, 30, 4);
    const height = readClamped(inputs.height, 1.8, 6, 2.5);
    const stick = readClamped(inputs.stick, 2, 12, 6);
    const jointLength = mode === "extension" ? readClamped(inputs.joint, 1, 30, 4) : 0;
    const dampSeam = mode === "extension" ? readClamped(inputs.dampSeam, 1, 30, 4) : 0;

    const isExtension = mode === "extension";
    const perimeter = isExtension ? length + 2 * width : 2 * (length + width);
    // Узел стыка добавляет обвязку и стойки по линии примыкания к дому.
    const perimeterTotal = perimeter + (isExtension ? jointLength : 0);

    const floorArea = length * width;
    const ceilingArea = length * width;
    const wallArea = perimeter * height;

    const joistStep = readClamped(inputs.joistStep, 300, 1200, 590) / 1000;
    const beamStep = readClamped(inputs.beamStep, 300, 1200, 590) / 1000;
    const studStep = readClamped(inputs.studStep, 300, 1200, 600) / 1000;

    const joistCount = ceil(length / joistStep) + 1;
    const joistLength = joistCount * width;
    const beamCount = ceil(length / beamStep) + 1;
    const beamLength = beamCount * width;

    const sillTh = readClamped(inputs.sillTh, 25, 300, 150);
    const sillW = readClamped(inputs.sillW, 25, 300, 150);
    const joistTh = readClamped(inputs.joistTh, 25, 300, 50);
    const joistW = readClamped(inputs.joistW, 50, 300, 200);
    const wallTh = readClamped(inputs.wallTh, 25, 400, 50);
    const wallW = readClamped(inputs.wallW, 50, 400, 150);
    const beamTh = readClamped(inputs.beamTh, 25, 300, 50);
    const beamW = readClamped(inputs.beamW, 50, 300, 200);
    const crossTh = readClamped(inputs.crossTh, 20, 100, 45);
    const crossW = readClamped(inputs.crossW, 20, 100, 45);

    // Каркас: стойки плюс обвязки стен.
    // Финская: одинарная верхняя обвязка + врезной ригель во всю стену (2 линии по периметру).
    // Канадская: двойная верхняя обвязка + нижняя (3 линии по периметру) + хедеры над проёмами.
    const studsCount = material === "frame" ? ceil(perimeterTotal / studStep) + 1 : 0;
    const topLines = material === "frame" ? (tech === "canadian" ? 3 : 2) : 0;
    const wallFrameLength = studsCount * height + topLines * perimeterTotal;
    // Хедеры над проёмами: один проём на каждые 3 м стены, по 2 доски × 1,2 м.
    const openingCount = material === "frame" ? ceil(perimeterTotal / OPENING_STEP) : 0;
    const headerLength = material === "frame" && tech === "canadian"
      ? openingCount * HEADER_PIECES * HEADER_LENGTH
      : 0;

    // Брус и блок: количество рядов по высоте венца (большая сторона сечения).
    const rowHeight = Math.max(wallTh, wallW) / 1000;
    const rows = ceil(height / rowHeight);
    const wallRowsLength = perimeterTotal * rows;

    const wallLength = material === "frame" ? wallFrameLength + headerLength : wallRowsLength;

    // Брусок 45×45: обрешётка вентзазора и перекрёстные перемычки.
    const ventRows = ceil(height / VENT_STEP);
    const ventLength = perimeterTotal * ventRows;
    const crossLength = (floorArea + ceilingArea) / CROSS_AREA * CROSS_PIECE;
    const crossTotalLength = ventLength + crossLength;

    // Запас на подрезку задаётся отдельно для каждого узла.
    const sillWaste = readClamped(inputs.sillWaste, 0, 50, 10) / 100;
    const joistWaste = readClamped(inputs.joistWaste, 0, 50, 10) / 100;
    const wallWaste = readClamped(inputs.wallWaste, 0, 50, 10) / 100;
    const beamWaste = readClamped(inputs.beamWaste, 0, 50, 10) / 100;
    const crossWaste = readClamped(inputs.crossWaste, 0, 50, 10) / 100;

    const items = [
      {
        name: "Обвязка фундамента",
        note: "Сечение " + intFormat.format(sillTh) + "×" + intFormat.format(sillW) +
          " мм, периметр " + oneFormat.format(perimeterTotal) + " м",
        length: perimeterTotal,
        volume: perimeterTotal * sectionArea(sillTh, sillW),
        waste: sillWaste
      },
      {
        name: "Лаги пола",
        note: "Сечение " + intFormat.format(joistTh) + "×" + intFormat.format(joistW) +
          " мм, " + intFormat.format(joistCount) + " шт. × " + oneFormat.format(width) +
          " м, шаг " + intFormat.format(joistStep * 1000) + " мм",
        length: joistLength,
        volume: joistLength * sectionArea(joistTh, joistW),
        waste: joistWaste
      },
      {
        name: material === "frame"
          ? (tech === "canadian" ? "Стойки, двойная обвязка и хедеры стен" : "Стойки, обвязки и ригели стен")
          : "Ряды стен",
        note: material === "frame"
          ? "Сечение " + intFormat.format(wallTh) + "×" + intFormat.format(wallW) +
            " мм, " + intFormat.format(studsCount) + " стоек × " + oneFormat.format(height) +
            " м + " + topLines + " обвязки по " + oneFormat.format(perimeterTotal) + " м" +
            (headerLength ? " + хедеры " + oneFormat.format(headerLength) + " м (" + openingCount + " проёмов)" : "")
          : "Сечение " + intFormat.format(wallTh) + "×" + intFormat.format(wallW) +
            " мм, " + intFormat.format(rows) + " рядов × " + oneFormat.format(perimeterTotal) + " м",
        length: wallLength,
        volume: wallLength * sectionArea(wallTh, wallW),
        waste: wallWaste
      },
      {
        name: "Балки потолочного перекрытия",
        note: "Сечение " + intFormat.format(beamTh) + "×" + intFormat.format(beamW) +
          " мм, " + intFormat.format(beamCount) + " шт. × " + oneFormat.format(width) +
          " м, шаг " + intFormat.format(beamStep * 1000) + " мм",
        length: beamLength,
        volume: beamLength * sectionArea(beamTh, beamW),
        waste: beamWaste
      },
      {
        name: "Контрбрусок перекрёстного утепления и вентзазора",
        note: "Сечение " + intFormat.format(crossTh) + "×" + intFormat.format(crossW) +
          " мм, вентзазор " + oneFormat.format(ventLength) + " м + перемычки " +
          oneFormat.format(crossLength) + " м",
        length: crossTotalLength,
        volume: crossTotalLength * sectionArea(crossTh, crossW),
        waste: crossWaste
      }
    ];

    // Доска крепления пристроя к дому с демпферным швом.
    if (isExtension && dampSeam > 0) {
      items.push({
        name: "Доска крепления к дому (демпферный шов)",
        note: "Сечение " + intFormat.format(wallTh) + "×" + intFormat.format(wallW) +
          " мм, длина по линии примыкания " + oneFormat.format(dampSeam) + " м",
        length: dampSeam,
        volume: dampSeam * sectionArea(wallTh, wallW),
        waste: wallWaste
      });
    }

    // Блок считается штуками, а не хлыстами 6 м.
    if (material === "block") {
      const blockPieces = rows * ceil(perimeterTotal / (wallW / 1000));
      const blockVolume = blockPieces * (wallTh / 1000) * rowHeight * (wallW / 1000);
      const wallItem = items[2];
      wallItem.note += ", блоков " + intFormat.format(blockPieces) + " шт.";
      wallItem.volume = blockVolume;
      wallItem.blockPieces = blockPieces;
    }

    items.forEach((item) => {
      const itemWaste = Number.isFinite(item.waste) ? item.waste : 0.1;
      const withWaste = item.length * (1 + itemWaste);
      item.withWaste = withWaste;
      item.volumeWithWaste = item.volume * (1 + itemWaste);
      item.sticks = item.blockPieces
        ? item.blockPieces
        : ceil(withWaste / stick);
      item.unit = item.blockPieces ? "шт. блоков" : "шт. по " + oneFormat.format(stick) + " м";
    });

    return {
      mode,
      material,
      tech,
      length,
      width,
      height,
      stick,
      jointLength,
      dampSeam,
      openingCount,
      headerLength,
      isExtension,
      perimeter,
      perimeterTotal,
      floorArea,
      ceilingArea,
      wallArea,
      joistCount,
      beamCount,
      studsCount,
      rows,
      ventLength,
      crossLength,
      items
    };
  }

  function collectInsulation(data) {
    const floorThickness = readClamped(inputs.insFloor, 50, 400, 200);
    const wallThickness = readClamped(inputs.insWall, 50, 400, 150);
    const ceilingThickness = readClamped(inputs.insCeiling, 50, 500, 200);

    const rows = [
      {
        name: "Утеплитель пола",
        note: "Площадь " + oneFormat.format(data.floorArea) + " м², толщина " +
          intFormat.format(floorThickness) + " мм",
        area: data.floorArea,
        volume: data.floorArea * floorThickness / 1000
      },
      {
        name: "Утеплитель стен",
        note: "Площадь " + oneFormat.format(data.wallArea) + " м², толщина " +
          intFormat.format(wallThickness) + " мм",
        area: data.wallArea,
        volume: data.wallArea * wallThickness / 1000
      },
      {
        name: "Утеплитель потолка",
        note: "Площадь " + oneFormat.format(data.ceilingArea) + " м², толщина " +
          intFormat.format(ceilingThickness) + " мм",
        area: data.ceilingArea,
        volume: data.ceilingArea * ceilingThickness / 1000
      }
    ];

    rows.forEach((row) => {
      row.packs = ceil(row.volume / PACK_VOLUME);
    });

    const volume = rows.reduce((sum, row) => sum + row.volume, 0);
    const packs = rows.reduce((sum, row) => sum + row.packs, 0);

    return { rows, volume, packs, floorThickness, wallThickness, ceilingThickness };
  }

  function collectFilms(data) {
    const vaporArea = (data.wallArea + data.ceilingArea) * FILM_RESERVE;
    const membraneArea = data.wallArea * FILM_RESERVE;
    const vaporRolls = ceil(vaporArea / FILM_ROLL);
    const membraneRolls = ceil(membraneArea / FILM_ROLL);
    const tapeLength = (vaporArea + membraneArea) / FILM_ROLL_WIDTH;
    const tapeRolls = ceil(tapeLength / TAPE_ROLL);
    const meshArea = data.floorArea * MESH_RESERVE;
    const meshRolls = ceil(meshArea / MESH_ROLL);

    return {
      vaporArea,
      vaporRolls,
      membraneArea,
      membraneRolls,
      tapeLength,
      tapeRolls,
      meshArea,
      meshRolls
    };
  }

  function collectFasteners(data) {
    const supports = 2 * (data.joistCount + data.beamCount);
    const jointNodes = data.isExtension ? ceil(data.jointLength / VENT_STEP) + 1 : 0;
    const headerAngles = data.material === "frame" && data.tech === "canadian"
      ? 2 * data.openingCount
      : 0;
    const corners = 2 * ceil(data.perimeterTotal / VENT_STEP) +
      (data.material === "frame" ? 2 * data.studsCount : 0) +
      headerAngles +
      2 * jointNodes;
    const nails120 = (data.material === "frame" ? 8 * data.studsCount : 0) +
      8 * data.joistCount + 8 * data.beamCount +
      (data.material === "frame" && data.tech === "canadian" ? 8 * data.openingCount : 0) +
      (data.isExtension ? 8 * jointNodes : 0);
    const nails90 = ceil((data.ventLength + data.crossLength) / VENT_STEP) * 4;
    // Саморезы: узлы примыкания пристроя к дому и хедеры канадского каркаса.
    const screws = (data.isExtension ? 4 * jointNodes : 0) + headerAngles * 2;
    const anchors = data.isExtension ? 2 * jointNodes : 0;
    const nailsKg = (nails90 + nails120) * 0.005; // кг, ~5 г на гвоздь.
    const screwsKg = screws * SCREW_KG;

    return { supports, corners, nails90, nails120, screws, anchors, jointNodes, nailsKg, screwsKg };
  }

  function groupRow(title) {
    return '<tr class="bom-group"><td colspan="3">' + title + "</td></tr>";
  }

  function dataRow(name, note, value, strong) {
    return "<tr>" +
      "<td>" + name + "</td>" +
      '<td class="fasteners-note">' + note + "</td>" +
      '<td class="fasteners-num' + (strong ? " fasteners-num--strong" : "") + '">' + value + "</td>" +
      "</tr>";
  }

  function buildTableRows(data, insulation, films, fasteners) {
    const rows = [];

    rows.push(groupRow("Пиломатериал"));
    data.items.forEach((item) => {
      rows.push(dataRow(
        item.name,
        item.note + ", с запасом " + oneFormat.format(item.withWaste) + " м",
        intFormat.format(item.sticks) + " " + item.unit + " / " +
          decimalFormat.format(item.volumeWithWaste) + " м³",
        true
      ));
    });

    const lumberVolume = data.items.reduce((sum, item) => sum + item.volumeWithWaste, 0);
    const lumberSticks = data.items.reduce((sum, item) => sum + item.sticks, 0);
    rows.push(dataRow(
      "Итого пиломатериал",
      "Все типоразмеры с индивидуальным запасом на каждый узел",
      intFormat.format(lumberSticks) + " шт. / " + decimalFormat.format(lumberVolume) + " м³",
      true
    ));

    rows.push(groupRow("Утеплитель"));
    insulation.rows.forEach((row) => {
      rows.push(dataRow(
        row.name,
        row.note,
        oneFormat.format(row.area) + " м² / " + decimalFormat.format(row.volume) +
          " м³ / " + intFormat.format(row.packs) + " пачек"
      ));
    });
    rows.push(dataRow(
      "Итого утеплитель",
      "Пачка 0,36 м³",
      decimalFormat.format(insulation.volume) + " м³ / " + intFormat.format(insulation.packs) + " пачек",
      true
    ));

    rows.push(groupRow("Плёнки, сетка и скотч"));
    rows.push(dataRow(
      "Пароизоляция",
      "Стены и потолок, запас 15 % на нахлёсты, рулон 70 м²",
      oneFormat.format(films.vaporArea) + " м² / " + intFormat.format(films.vaporRolls) + " рулонов"
    ));
    rows.push(dataRow(
      "Ветро-влагозащитная мембрана",
      "Стены, запас 15 % на нахлёсты, рулон 70 м²",
      oneFormat.format(films.membraneArea) + " м² / " + intFormat.format(films.membraneRolls) + " рулонов"
    ));
    rows.push(dataRow(
      "Скотч для проклейки стыков",
      "Стыки по ширине рулона 1,5 м, ролик 25 м",
      intFormat.format(Math.ceil(films.tapeLength)) + " м / " + intFormat.format(films.tapeRolls) + " роликов"
    ));
    rows.push(dataRow(
      "Сетка от грызунов 6×6 мм",
      "Цокольное перекрытие с нахлёстом 10 %, оцинкованная сварная, рулон 1 × 15 м",
      oneFormat.format(films.meshArea) + " м² / " + intFormat.format(films.meshRolls) + " рулонов"
    ));

    rows.push(groupRow("Крепёж и металл"));
    rows.push(dataRow(
      "Опоры бруса",
      "По 2 шт. на каждую лагу пола и балку потолка",
      intFormat.format(fasteners.supports) + " шт."
    ));
    rows.push(dataRow(
      "Уголки металлические усиленные",
      "Узлы обвязки и стоек" + (data.isExtension ? " + узел примыкания пристроя" : ""),
      intFormat.format(fasteners.corners) + " шт."
    ));
    rows.push(dataRow(
      "Гвозди 90 мм",
      "Обрешётка вентзазора и перекрёстные перемычки, 4 шт. на 0,6 м",
      intFormat.format(fasteners.nails90) + " шт. / " + decimalFormat.format(fasteners.nails90 * 0.005) + " кг"
    ));
    rows.push(dataRow(
      "Гвозди 120 мм",
      "Стойки, лаги, балки и хедеры, 8 шт. на элемент",
      intFormat.format(fasteners.nails120) + " шт. / " + decimalFormat.format(fasteners.nails120 * 0.005) + " кг"
    ));
    rows.push(dataRow(
      "Конструкционные саморезы",
      "Узлы примыкания и хедеры, ≈ 0,05 кг на саморез",
      intFormat.format(fasteners.screws) + " шт. / " + decimalFormat.format(fasteners.screwsKg) + " кг"
    ));

    if (data.isExtension) {
      rows.push(dataRow(
        "Анкеры крепёжные",
        "Крепление доски примыкания к основному дому, 2 шт. на узел",
        intFormat.format(fasteners.anchors) + " шт."
      ));
    }

    return { rows, lumberVolume, lumberSticks };
  }

  function calculate() {
    const data = collectTimber();
    const insulation = collectInsulation(data);
    const films = collectFilms(data);
    const fasteners = collectFasteners(data);
    const table = buildTableRows(data, insulation, films, fasteners);

    tableBody.innerHTML = table.rows.join("");
    tableTotal.textContent = decimalFormat.format(table.lumberVolume) + " м³";

    totalLumberOutput.textContent = decimalFormat.format(table.lumberVolume) + " м³";
    totalSticksOutput.textContent = intFormat.format(table.lumberSticks) + " шт.";
    insulationTotalOutput.textContent = decimalFormat.format(insulation.volume) + " м³";
    insulationPacksOutput.textContent = intFormat.format(insulation.packs) + " шт.";
    vaporTotalOutput.textContent = intFormat.format(Math.ceil(films.vaporArea)) + " м²";
    membraneTotalOutput.textContent = intFormat.format(Math.ceil(films.membraneArea)) + " м²";
    meshTotalOutput.textContent = intFormat.format(Math.ceil(films.meshArea)) + " м²";
    fastenersTotalOutput.textContent =
      intFormat.format(fasteners.screws) + " саморезов (" + decimalFormat.format(fasteners.screwsKg) + " кг), " +
      intFormat.format(fasteners.corners) + " уголков" +
      (data.isExtension ? ", " + intFormat.format(fasteners.anchors) + " анкеров" : "");

    const modeText = data.isExtension
      ? "Пристрой: 3 стены, периметр " + oneFormat.format(data.perimeter) +
        " м, узел стыка по " + oneFormat.format(data.jointLength) + " м, демпферный шов " +
        oneFormat.format(data.dampSeam) + " м"
      : "Отдельный дом: 4 стены, периметр " + oneFormat.format(data.perimeter) + " м";
    const materialText = data.material === "frame"
      ? "каркасные стойки " + intFormat.format(data.studsCount) + " шт. (" +
        (data.tech === "canadian" ? "канадская схема: двойная обвязка + хедеры" : "финская схема: одинарная обвязка + врезной ригель") + ")"
      : data.material === "timber"
        ? intFormat.format(data.rows) + " рядов бруса"
        : intFormat.format(data.rows) + " рядов блоков";

    const recommendation = modeText + ". " + materialText +
      ". Пиломатериал с запасом по каждому узлу — " +
      decimalFormat.format(table.lumberVolume) + " м³ (" + intFormat.format(table.lumberSticks) +
      " хлыстов). Утеплитель — " + decimalFormat.format(insulation.volume) + " м³, " +
      intFormat.format(insulation.packs) + " пачек. Плёнки: " +
      intFormat.format(films.vaporRolls) + " и " + intFormat.format(films.membraneRolls) +
      " рулонов, сетка — " + intFormat.format(films.meshRolls) + " рулонов. " +
      "Крепёж: " + decimalFormat.format(fasteners.nailsKg + fasteners.screwsKg) + " кг гвоздей и саморезов.";
    recommendationOutput.textContent = recommendation;

    lastResult = {
      data,
      insulation,
      films,
      fasteners,
      lumberVolume: table.lumberVolume,
      lumberSticks: table.lumberSticks,
      recommendation
    };

    return lastResult;
  }

  function showToast(message) {
    if (!toast) {
      return;
    }

    toast.textContent = message;
    toast.classList.add("is-visible");

    window.clearTimeout(toastTimer);
    toastTimer = window.setTimeout(() => {
      toast.classList.remove("is-visible");
    }, 2800);
  }

  function buildEstimateText(result) {
    const data = result.data;
    const insulation = result.insulation;
    const films = result.films;
    const fasteners = result.fasteners;
    const lines = [];

    lines.push("МастерРасчёт — ведомость материалов");
    lines.push(data.isExtension
      ? "Режим: пристрой к дому (3 стены + узел стыка)"
      : "Режим: отдельный дом (4 стены)");
    lines.push("Материал стен: " + (data.material === "frame"
      ? "каркас (" + (data.tech === "canadian"
        ? "канадская схема: двойная верхняя обвязка + хедеры"
        : "финская схема: одинарная верхняя обвязка + врезной ригель") + ")"
      : data.material === "timber" ? "брус" : "газобетон / блок"));
    lines.push("Габариты: " + oneFormat.format(data.length) + " × " + oneFormat.format(data.width) +
      " м, высота стен " + oneFormat.format(data.height) + " м");
    lines.push("Периметр: " + oneFormat.format(data.perimeter) + " м");
    if (data.isExtension) {
      lines.push("Узел стыка: " + oneFormat.format(data.jointLength) +
        " м, демпферный шов: " + oneFormat.format(data.dampSeam) + " м");
    }
    lines.push("Хлыст: " + oneFormat.format(data.stick) + " м, запас на подрезку — по каждому узлу отдельно");
    lines.push("");
    lines.push("Пиломатериал:");

    data.items.forEach((item) => {
      lines.push("- " + item.name + ": " + intFormat.format(item.sticks) + " " + item.unit +
        ", " + decimalFormat.format(item.volumeWithWaste) + " м³");
    });

    lines.push("Итого пиломатериал: " + decimalFormat.format(result.lumberVolume) + " м³, " +
      intFormat.format(result.lumberSticks) + " шт.");
    lines.push("");
    lines.push("Утеплитель:");
    insulation.rows.forEach((row) => {
      lines.push("- " + row.name + ": " + oneFormat.format(row.area) + " м², " +
        decimalFormat.format(row.volume) + " м³, " + intFormat.format(row.packs) + " пачек");
    });
    lines.push("Итого утеплитель: " + decimalFormat.format(insulation.volume) + " м³, " +
      intFormat.format(insulation.packs) + " пачек");
    lines.push("");
    lines.push("Пароизоляция: " + oneFormat.format(films.vaporArea) + " м², " +
      intFormat.format(films.vaporRolls) + " рулонов");
    lines.push("Мембрана: " + oneFormat.format(films.membraneArea) + " м², " +
      intFormat.format(films.membraneRolls) + " рулонов");
    lines.push("Скотч: " + intFormat.format(Math.ceil(films.tapeLength)) + " м, " +
      intFormat.format(films.tapeRolls) + " роликов");
    lines.push("Сетка от грызунов: " + oneFormat.format(films.meshArea) + " м², " +
      intFormat.format(films.meshRolls) + " рулонов");
    lines.push("");
    lines.push("Крепёж:");
    lines.push("- Опоры бруса: " + intFormat.format(fasteners.supports) + " шт.");
    lines.push("- Уголки усиленные: " + intFormat.format(fasteners.corners) + " шт.");
    lines.push("- Гвозди 90 мм: " + intFormat.format(fasteners.nails90) + " шт. / " +
      decimalFormat.format(fasteners.nails90 * 0.005) + " кг");
    lines.push("- Гвозди 120 мм: " + intFormat.format(fasteners.nails120) + " шт. / " +
      decimalFormat.format(fasteners.nails120 * 0.005) + " кг");
    lines.push("- Саморезы конструкционные: " + intFormat.format(fasteners.screws) + " шт. / " +
      decimalFormat.format(fasteners.screwsKg) + " кг");
    if (data.isExtension) {
      lines.push("- Анкеры: " + intFormat.format(fasteners.anchors) + " шт.");
    }
    lines.push("");
    lines.push(result.recommendation);
    lines.push("Расчёт справочный. Сечения, шаг и крепёж проверяйте по нагрузке и проекту.");

    return lines.join("\n");
  }

  function fallbackCopy(text) {
    const textarea = document.createElement("textarea");
    textarea.value = text;
    textarea.setAttribute("readonly", "");
    textarea.style.position = "fixed";
    textarea.style.left = "-9999px";
    textarea.style.top = "0";
    document.body.appendChild(textarea);
    textarea.select();
    textarea.setSelectionRange(0, textarea.value.length);

    let copied = false;
    try {
      copied = document.execCommand("copy");
    } catch (error) {
      copied = false;
    }

    document.body.removeChild(textarea);
    return copied;
  }

  function copyEstimate() {
    const result = calculate();
    const text = buildEstimateText(result);

    if (navigator.clipboard && window.isSecureContext) {
      navigator.clipboard.writeText(text)
        .then(() => showToast("Смета скопирована"))
        .catch(() => {
          const copied = fallbackCopy(text);
          showToast(copied ? "Смета скопирована" : "Не удалось скопировать смету");
        });
      return;
    }

    const copied = fallbackCopy(text);
    showToast(copied ? "Смета скопирована" : "Не удалось скопировать смету");
  }

  function initialize() {
    if (!tableBody) {
      return;
    }

    document.addEventListener("input", (event) => {
      const target = event.target;
      if (target instanceof HTMLInputElement && target.type === "number") {
        calculate();
      }
    });

    document.addEventListener("change", (event) => {
      const target = event.target;
      if (target instanceof HTMLSelectElement || target instanceof HTMLInputElement) {
        syncMode(false);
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

    copyButton.addEventListener("click", copyEstimate);

    syncMode(false);
    calculate();
  }

  initialize();
})();
