// Калькулятор стропильной системы и пиломатериала на крышу.
(function () {
  "use strict";

  const RESERVE = 10; // запас на подрезку, %
  const WOOD_DENSITY = 500; // кг/м³, средняя плотность хвойной древесины.

  const intFormat = new Intl.NumberFormat("ru-RU", { maximumFractionDigits: 0 });
  const decimalFormat = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 3
  });
  const oneFormat = new Intl.NumberFormat("ru-RU", {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1
  });

  const slopeInput = document.getElementById("slope-length");
  const roofLengthInput = document.getElementById("roof-length");
  const rafterStepInput = document.getElementById("rafter-step");
  const rafterSectionSelect = document.getElementById("rafter-section");
  const obreshetkaStepInput = document.getElementById("obreshetka-step");
  const obreshetkaSectionSelect = document.getElementById("obreshetka-section");
  const counterSectionSelect = document.getElementById("counter-section");
  const ridgeHeightInput = document.getElementById("ridge-height");
  const schemeOptions = Array.from(document.querySelectorAll("[data-scheme-option]"));

  const rafterCountOutput = document.getElementById("rafter-count");
  const rafterVolumeOutput = document.getElementById("rafter-volume");
  const obreshetkaVolumeOutput = document.getElementById("obreshetka-volume");
  const counterVolumeOutput = document.getElementById("counter-volume");
  const totalVolumeOutput = document.getElementById("total-volume");
  const boardsOutput = document.getElementById("boards-count");
  const weightOutput = document.getElementById("total-weight");
  const schemeLumberOutput = document.getElementById("scheme-lumber");
  const schemeConnectorsOutput = document.getElementById("scheme-connectors");
  const recommendationOutput = document.getElementById("rafters-recommendation");

  const tableBody = document.getElementById("material-body");
  const tableTotal = document.getElementById("material-foot-total");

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

  // Площадь сечения из строки вида "50x150" (мм) в м².
  function sectionArea(section) {
    const parts = String(section).split("x");
    const w = parseInt(parts[0], 10) || 0;
    const h = parseInt(parts[1], 10) || 0;
    return w * h / 1000000;
  }

  function getScheme() {
    const checked = document.querySelector('input[name="rafter-scheme"]:checked');
    return checked && checked.value === "finnish" ? "finnish" : "canadian";
  }

  function syncScheme() {
    schemeOptions.forEach((option) => {
      const input = option.querySelector("input");
      option.classList.toggle("is-active", Boolean(input && input.checked));
    });
  }

  function ceil(value) {
    return Math.ceil(value - 1e-9);
  }

  // Дополнительные материалы по выбранной схеме стропил.
  function collectScheme(scheme, rafterCount, roofLength, slopeLength, ridgeHeight) {
    const halfSpan = Math.sqrt(Math.max(0.01, slopeLength * slopeLength - ridgeHeight * ridgeHeight));
    const tieLength = 2 * halfSpan;
    const items = [];
    let plywoodSheets = 0;
    let gussetsCount = 0;

    if (scheme === "canadian") {
      const purlinArea = sectionArea("50x200");
      const postArea = sectionArea("100x100");
      const tieArea = sectionArea("50x150");
      const postsCount = ceil(roofLength / 2.5) + 1;

      items.push({
        name: "Коньковый прогон",
        note: "Брус 50×200 мм, длина крыши " + oneFormat.format(roofLength) + " м",
        volume: roofLength * purlinArea,
        area: purlinArea
      });
      items.push({
        name: "Подконьковые стойки",
        note: "Брус 100×100 мм, " + postsCount + " шт. × " + oneFormat.format(ridgeHeight) + " м",
        volume: postsCount * ridgeHeight * postArea,
        area: postArea
      });
      items.push({
        name: "Затяжки стропил",
        note: "Доска 50×150 мм, " + rafterCount + " шт. × " + oneFormat.format(tieLength) + " м",
        volume: rafterCount * tieLength * tieArea,
        area: tieArea
      });
    } else {
      const chordArea = sectionArea("50x150");
      gussetsCount = rafterCount * 4; // по 4 накладки на ферму.
      const gussetArea = gussetsCount * 0.3 * 0.3;
      plywoodSheets = ceil(gussetArea / 3.125); // лист ФСФ 1,25 × 2,5 м.

      items.push({
        name: "Нижний пояс фермы",
        note: "Доска 50×150 мм, " + rafterCount + " ферм × " + oneFormat.format(tieLength) + " м",
        volume: rafterCount * tieLength * chordArea,
        area: chordArea
      });
    }

    let volume = 0;
    let boards = 0;
    items.forEach((item) => {
      item.volume = item.volume * (1 + RESERVE / 100);
      item.boards = ceil(item.volume / (6 * item.area));
      volume += item.volume;
      boards += item.boards;
    });

    return {
      scheme,
      items,
      volume,
      boards,
      plywoodSheets,
      gussetsCount,
      tieLength
    };
  }

  function calculate() {
    const slopeLength = readClamped(slopeInput, 1, 30, 6);
    const roofLength = readClamped(roofLengthInput, 1, 100, 10);
    const rafterStep = readClamped(rafterStepInput, 300, 1200, 600);
    const rafterSection = rafterSectionSelect.value;
    const obreshetkaStep = readClamped(obreshetkaStepInput, 200, 600, 350);
    const obreshetkaSection = obreshetkaSectionSelect.value;
    const counterSection = counterSectionSelect.value;
    const ridgeHeight = readClamped(ridgeHeightInput, 0.5, 6, 2);
    const scheme = getScheme();

    const rafterArea = sectionArea(rafterSection);
    const obreshetkaArea = sectionArea(obreshetkaSection);
    const counterArea = sectionArea(counterSection);

    // Количество стропил по длине крыши.
    const rafterCount = ceil(roofLength / (rafterStep / 1000)) + 1;
    const rafterVolume = rafterCount * slopeLength * rafterArea;

    // Обрешётка: ряды по длине ската, длина каждого — длина крыши.
    const obreshetkaRows = ceil(slopeLength / (obreshetkaStep / 1000)) + 1;
    const obreshetkaVolume = obreshetkaRows * roofLength * obreshetkaArea;

    // Контробрешётка: по каждому стропилу.
    const counterVolume = rafterCount * slopeLength * counterArea;

    const schemeData = collectScheme(scheme, rafterCount, roofLength, slopeLength, ridgeHeight);

    const totalVolume = rafterVolume + obreshetkaVolume + counterVolume + schemeData.volume;
    const totalWithReserve = totalVolume * (1 + RESERVE / 100);

    // Досок 6 м по объёму: считаем по суммарному объёму и средней доске 6 м.
    const board6 = 6;
    // Оценка через объём одной доски каждого сечения.
    const rafterBoardVol = board6 * rafterArea;
    const obreshetkaBoardVol = board6 * obreshetkaArea;
    const counterBoardVol = board6 * counterArea;
    const boards =
      Math.ceil(rafterVolume * (1 + RESERVE / 100) / rafterBoardVol - 1e-9) +
      Math.ceil(obreshetkaVolume * (1 + RESERVE / 100) / obreshetkaBoardVol - 1e-9) +
      Math.ceil(counterVolume * (1 + RESERVE / 100) / counterBoardVol - 1e-9) +
      schemeData.boards;

    const weight = totalVolume * WOOD_DENSITY;

    const rows = [
      {
        name: "Стропила",
        note: rafterCount + " шт. × " + oneFormat.format(slopeLength) + " м, сечение " + rafterSection + " мм",
        value: decimalFormat.format(rafterVolume) + " м³"
      },
      {
        name: "Обрешётка",
        note: obreshetkaRows + " рядов × " + oneFormat.format(roofLength) + " м, сечение " + obreshetkaSection + " мм",
        value: decimalFormat.format(obreshetkaVolume) + " м³"
      },
      {
        name: "Контробрешётка",
        note: rafterCount + " шт. × " + oneFormat.format(slopeLength) + " м, сечение " + counterSection + " мм",
        value: decimalFormat.format(counterVolume) + " м³"
      }
    ];

    schemeData.items.forEach((item) => {
      rows.push({
        name: item.name,
        note: item.note + ", с запасом 10 %",
        value: decimalFormat.format(item.volume) + " м³ / " + item.boards + " шт. 6 м"
      });
    });

    if (scheme === "finnish") {
      rows.push({
        name: "Фанерные накладки / МЗП",
        note: "По 4 накладки 300×300 мм на ферму: фанера ФСФ 12 мм, лист 1,25 × 2,5 м; альтернатива — МЗП",
        value: intFormat.format(schemeData.plywoodSheets) + " листов фанеры / " +
          intFormat.format(schemeData.gussetsCount) + " МЗП"
      });
    }

    rows.push(
      {
        name: "Итого объём",
        note: "Сумма по всем элементам",
        value: decimalFormat.format(totalVolume) + " м³"
      },
      {
        name: "С запасом 10 %",
        note: "На подрезку и отходы",
        value: decimalFormat.format(totalWithReserve) + " м³"
      },
      {
        name: "Досок 6 м",
        note: "Все сечения суммарно",
        value: intFormat.format(boards) + " шт."
      },
      {
        name: "Вес конструкции",
        note: "Плотность 500 кг/м³",
        value: intFormat.format(Math.round(weight)) + " кг"
      }
    );

    tableBody.innerHTML = rows.map((row) => (
      "<tr>" +
        "<td>" + row.name + "</td>" +
        '<td class="fasteners-note">' + row.note + "</td>" +
        '<td class="fasteners-num fasteners-num--strong">' + row.value + "</td>" +
      "</tr>"
    )).join("");

    tableTotal.textContent = decimalFormat.format(totalWithReserve) + " м³";

    rafterCountOutput.textContent = intFormat.format(rafterCount) + " шт.";
    rafterVolumeOutput.textContent = decimalFormat.format(rafterVolume) + " м³";
    obreshetkaVolumeOutput.textContent = decimalFormat.format(obreshetkaVolume) + " м³";
    counterVolumeOutput.textContent = decimalFormat.format(counterVolume) + " м³";
    totalVolumeOutput.textContent = decimalFormat.format(totalWithReserve) + " м³";
    boardsOutput.textContent = intFormat.format(boards) + " шт.";
    weightOutput.textContent = intFormat.format(Math.round(weight)) + " кг";
    schemeLumberOutput.textContent = decimalFormat.format(schemeData.volume) + " м³";
    schemeConnectorsOutput.textContent = scheme === "finnish"
      ? intFormat.format(schemeData.plywoodSheets) + " листов фанеры / " + intFormat.format(schemeData.gussetsCount) + " МЗП"
      : "не требуется";

    const schemeText = scheme === "canadian"
      ? "Канадская схема: коньковый прогон 50×200, подконьковые стойки 100×100, затяжки 50×150"
      : "Финская схема: " + rafterCount + " ферм на фанерных накладках (" +
        schemeData.plywoodSheets + " листов ФСФ 12 мм) или МЗП (" + schemeData.gussetsCount +
        " пластин), нижний пояс ферм 50×150";

    const recommendation = "Стропил: " + rafterCount + " шт. с шагом " + intFormat.format(rafterStep) +
      " мм. " + schemeText + " — дополнительно " + decimalFormat.format(schemeData.volume) +
      " м³ пиломатериала. Общий объём пиломатериала с запасом 10 % — " +
      decimalFormat.format(totalWithReserve) + " м³, вес около " + intFormat.format(Math.round(weight)) +
      " кг. Проверьте сечение и шаг по нагрузке и пролёту.";
    recommendationOutput.textContent = recommendation;

    lastResult = {
      slopeLength,
      roofLength,
      rafterStep,
      rafterSection,
      obreshetkaStep,
      obreshetkaSection,
      counterSection,
      ridgeHeight,
      scheme,
      schemeData,
      rafterCount,
      rafterVolume,
      obreshetkaVolume,
      counterVolume,
      totalVolume,
      totalWithReserve,
      boards,
      weight,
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
    const lines = [];
    lines.push("МастерРасчёт — расчёт стропильной системы");
    lines.push("Длина ската: " + oneFormat.format(result.slopeLength) + " м");
    lines.push("Длина крыши по коньку: " + oneFormat.format(result.roofLength) + " м");
    lines.push("Шаг стропил: " + intFormat.format(result.rafterStep) + " мм, сечение " + result.rafterSection + " мм");
    lines.push("Шаг обрешётки: " + intFormat.format(result.obreshetkaStep) + " мм, сечение " + result.obreshetkaSection + " мм");
    lines.push("Контрбрус: " + result.counterSection + " мм");
    lines.push("Схема стропил: " + (result.scheme === "canadian"
      ? "канадская (коньковый прогон + стойки + наслонные стропила с затяжками)"
      : "финская (фермы на фанерных накладках / МЗП)"));
    lines.push("Высота подконьковой стойки / фермы: " + oneFormat.format(result.ridgeHeight) + " м");
    lines.push("");
    lines.push("Стропильные ноги: " + result.rafterCount + " шт.");
    lines.push("Объём стропил: " + decimalFormat.format(result.rafterVolume) + " м³");
    lines.push("Объём обрешётки: " + decimalFormat.format(result.obreshetkaVolume) + " м³");
    lines.push("Объём контробрешётки: " + decimalFormat.format(result.counterVolume) + " м³");
    result.schemeData.items.forEach((item) => {
      lines.push("- " + item.name + ": " + decimalFormat.format(item.volume) + " м³, " +
        item.boards + " шт. 6 м (" + item.note + ")");
    });
    if (result.scheme === "finnish") {
      lines.push("- Фанера ФСФ 12 мм: " + result.schemeData.plywoodSheets +
        " листов 1,25 × 2,5 м, либо МЗП: " + result.schemeData.gussetsCount + " шт.");
    }
    lines.push("Общий объём: " + decimalFormat.format(result.totalVolume) + " м³");
    lines.push("С запасом 10 %: " + decimalFormat.format(result.totalWithReserve) + " м³");
    lines.push("Досок 6 м: " + result.boards + " шт.");
    lines.push("Вес конструкции: " + intFormat.format(Math.round(result.weight)) + " кг");
    lines.push("");
    lines.push(result.recommendation);
    lines.push("Расчёт справочный. Сечения и шаг проверяйте по нагрузке.");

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
      if (event.target instanceof HTMLInputElement && event.target.type === "number") {
        calculate();
      }
    });

    document.addEventListener("change", (event) => {
      if (event.target instanceof HTMLSelectElement || event.target instanceof HTMLInputElement) {
        syncScheme();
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

    syncScheme();
    calculate();
  }

  initialize();
})();
