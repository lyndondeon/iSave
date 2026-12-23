// iSave | Dashboard and Transactions charts. Calendar keys match Transactions.Date, not created_at.
const chartMonths = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const chartColors = { income: "#477653", expenses: "#ce7666", net: "#356bc0", savings: "#8056c0" };

function chartPeriodStart(key, interval) {
    if (interval === "day") return key;
    if (interval === "week") return getWeekStart(key).padStart(10, "0");
    const date = new Date(key + "T00:00:00");
    date.setDate(1);
    if (interval === "quarter") date.setMonth(Math.floor(date.getMonth() / 3) * 3);
    if (interval === "year") date.setMonth(0);
    return localDateKey(date).padStart(10, "0");
}

function shiftChartDate(key, interval, count) {
    const date = new Date(key + "T00:00:00");
    if (interval === "day") date.setDate(date.getDate() + count);
    else if (interval === "week") date.setDate(date.getDate() + 7 * count);
    else date.setMonth(date.getMonth() + count * { month: 1, quarter: 3, year: 12 }[interval]);
    return localDateKey(date).padStart(10, "0");
}

// Compare six calendar periods, or explore one in detail. The current period ends today.
function chartWindow(chart, interval, page, today) {
    const count = chart === "income" || chart === "savings" ? 6 : 1;
    const current = chartPeriodStart(today, interval);
    const after = shiftChartDate(current, interval, 1 - page * count);
    const start = shiftChartDate(after, interval, -count);
    const end = page === 0 ? today : shiftChartDate(after, "day", -1);
    return { start, end, interval };
}

// Use finer detail for short ranges and calendar periods for longer comparisons.
function chartStep(chart, { start, end, interval }) {
    if (interval !== "custom") return chart === "net" ? "day" : interval;
    const days = (Date.parse(end) - Date.parse(start)) / 86400000 + 1;
    if (chart === "net") {
        if (days <= 366) return "day";
        return days <= 3652 ? "month" : "year";
    }
    if (days <= 14) return "day";
    if (days <= 84) return "week";
    if (days <= 366) return "month";
    if (days <= 1096) return "quarter";
    return "year";
}

function expenseCategory(row) {
    // The transaction table groups regular expenses under a single "Expenses" label.
    return row.Category?.trim() || (isLoanTransaction(row) ? "Loan" : "Uncategorized");
}

function categoryBreakdown(rows, hidden) {
    const sums = new Map();
    let total = 0;
    for (const row of rows) {
        if (getTransactionType(row) !== "expenses") continue;
        const name = expenseCategory(row);
        if (hidden.has(name)) continue;
        const cents = toCents(row.Amount);
        sums.set(name, (sums.get(name) || 0) + cents);
        total += cents;
    }
    const categories = Array.from(sums, ([name, cents]) => ({ name, cents }));
    categories.sort((a, b) => b.cents - a.cents || a.name.localeCompare(b.name));
    return { categories, total };
}

function chartSeries(rows, chart, range, step = chartStep(chart, range)) {
    const { start, end } = range;
    const buckets = new Map();
    for (const row of rows) {
        const key = chartPeriodStart(row.Date, step);
        if (!buckets.has(key)) buckets.set(key, []);
        buckets.get(key).push(row);
    }

    const points = [];
    let runningCents = 0;
    // A custom range can start and end partway through a calendar period.
    for (let date = start; date <= end;) {
        const key = chartPeriodStart(date, step);
        const totals = getTransactionTotals(buckets.get(key) || []);
        runningCents += toCents(totals.net);
        const next = shiftChartDate(key, step, 1);
        const last = next > end || next.length > 10; // The next period can fall past year 9999.
        points.push({
            date, end: last ? end : shiftChartDate(next, "day", -1),
            income: totals.income, expenses: totals.expenses,
            net: runningCents / 100, savings: totals.savingsRate
        });
        if (last) break;
        date = next;
    }
    return points;
}

// Flip at the edges and leave more room for a finger than a mouse pointer.
function chartTooltipPosition({ clientX, clientY, pointerType }, width, height, bounds) {
    const touch = pointerType === "touch";
    const gap = touch ? 30 : 14;
    let left = touch ? clientX - width / 2 : clientX + gap;
    if (!touch && left + width > bounds.right) left = clientX - width - gap;
    let top = clientY - height - gap;
    if (top < bounds.top) top = clientY + gap;
    return {
        left: Math.max(bounds.left, Math.min(left, bounds.right - width)),
        top: Math.max(bounds.top, Math.min(top, bounds.bottom - height))
    };
}

function setupChartTooltip(panel) {
    // Keep the overlay outside the clipped chart and scrollable category list.
    const tip = createTextElement("div", "", "chart-tooltip");
    const header = document.querySelector(".topbar");
    tip.hidden = true;
    // The chart slider and expense legend already expose the values to screen readers.
    tip.setAttribute("aria-hidden", "true");
    document.body.append(tip);
    let current;

    function hide() {
        tip.hidden = true;
    }

    function show(pointer, detail) {
        const view = window.visualViewport;
        const x = view?.offsetLeft || 0;
        const y = view?.offsetTop || 0;
        const rect = panel.getBoundingClientRect();
        const bounds = {
            left: Math.max(x, rect.left) + 8,
            right: Math.min(x + (view?.width || document.documentElement.clientWidth), rect.right) - 8,
            top: Math.max(y, header.getBoundingClientRect().bottom) + 8,
            bottom: y + (view?.height || window.innerHeight) - 8
        };
        if (current !== detail) {
            current = detail;
            tip.replaceChildren(createTextElement("strong", detail.title));
            for (const [label, value, color] of detail.rows) {
                const line = createTextElement("div", "", "chart-tooltip-row");
                const dot = createTextElement("span", "", "chart-dot");
                dot.style.background = color;
                line.append(dot, createTextElement("span", label), createTextElement("strong", value));
                tip.append(line);
            }
        }
        tip.style.maxWidth = Math.min(280, bounds.right - bounds.left) + "px";
        tip.hidden = false;
        const position = chartTooltipPosition(pointer, tip.offsetWidth, tip.offsetHeight, bounds);
        tip.style.transform = `translate(${position.left}px, ${position.top}px)`;
    }

    function bind(target, inspect) {
        // A touch scroll cancels the pointer. Only a completed tap pins the value.
        target.addEventListener("pointermove", event => {
            if (event.pointerType !== "touch") inspect(event);
        });
        target.addEventListener("pointerup", event => {
            if (event.isPrimary) inspect(event);
        });
        target.addEventListener("pointerleave", event => {
            if (event.pointerType !== "touch") hide();
        });
        target.addEventListener("pointercancel", hide);
    }

    document.addEventListener("pointerdown", hide, true);
    document.addEventListener("keydown", event => {
        if (event.key === "Escape" || event.key === "Tab") hide();
    });
    window.addEventListener("scroll", hide, true);
    window.addEventListener("resize", hide);
    window.addEventListener("blur", hide);
    window.visualViewport?.addEventListener("resize", hide);
    window.visualViewport?.addEventListener("scroll", hide);
    return { show, hide, bind };
}

function setupTransactionCharts() {
    const panel = document.getElementById("transactionChart");
    panel.insertAdjacentHTML("beforeend", `
        <div class="transactions-header">
            <div aria-live="polite">
                <h3 id="chartTitle">Expenses</h3>
                <p id="chartDates">Loading transactions…</p>
            </div>
            <div class="chart-controls">
                <button type="button" class="button button-secondary" id="categoryToggle" disabled
                    aria-expanded="false" aria-controls="categoryFilters">Categories</button>
                <div class="chart-period">
                    <button type="button" class="button button-secondary" id="chartPrevious" aria-label="Previous period" disabled>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m15 6-6 6 6 6"/></svg>
                    </button>
                    <select class="input" id="chartInterval" aria-label="Chart interval" disabled>
                        <option value="week">By Week</option>
                        <option value="month" selected>By Months</option>
                        <option value="quarter">By Quarter</option>
                        <option value="year">By Year</option>
                        <option value="custom">Custom Date Range</option>
                    </select>
                    <button type="button" class="button button-secondary" id="chartNext" aria-label="Next period" disabled>
                        <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="m9 6 6 6-6 6"/></svg>
                    </button>
                </div>
            </div>
        </div>
        <div id="chartRange" role="group" aria-label="Custom Date Range" hidden>
            <div class="form-group">
                <label for="chartStartDate">Start Date</label>
                <input class="input" type="date" id="chartStartDate" required />
            </div>
            <div class="form-group">
                <label for="chartEndDate">End Date</label>
                <input class="input" type="date" id="chartEndDate" required />
            </div>
        </div>
        <div id="categoryFilters" hidden>
            <label class="category-all"><input type="checkbox" id="allCategories" checked /> All categories</label>
            <div id="categoryChoices"></div>
        </div>
        <div id="chartBody"></div>`);
    const tooltip = setupChartTooltip(panel);
    const body = document.getElementById("chartBody");
    const cards = document.querySelectorAll(".summary-grid [data-chart]");
    const interval = document.getElementById("chartInterval");
    const dates = document.getElementById("chartDates");
    const customRange = document.getElementById("chartRange");
    const startDate = document.getElementById("chartStartDate");
    const endDate = document.getElementById("chartEndDate");
    const previous = document.getElementById("chartPrevious");
    const next = document.getElementById("chartNext");
    const toggle = document.getElementById("categoryToggle");
    const filters = document.getElementById("categoryFilters");
    const choices = document.getElementById("categoryChoices");
    const all = document.getElementById("allCategories");
    const hidden = new Set();
    const colors = new Map();
    const views = {
        expenses: { title: "Expenses", interval: "month", page: 0 },
        income: { title: "Income vs. expenses", interval: "week", page: 0 },
        net: { title: "Net cash flow", interval: "month", page: 0 },
        savings: { title: "Savings rate trend", interval: "month", page: 0 }
    };
    let chart = "expenses";
    let history = [];
    let today;
    let earliest;
    let redraw;

    function expandFilters(open) {
        tooltip.hide();
        filters.hidden = !open;
        toggle.setAttribute("aria-expanded", String(open));
    }

    function syncChoices() {
        all.checked = !hidden.size;
        all.indeterminate = hidden.size > 0 && hidden.size < colors.size;
        toggle.textContent = hidden.size ? `Categories (${colors.size - hidden.size}/${colors.size})` : "Categories";
    }

    function buildChoices() {
        const names = new Set(history.filter(row => getTransactionType(row) === "expenses").map(expenseCategory));
        for (const name of hidden) if (!names.has(name)) hidden.delete(name);
        const palette = ["#477653", "#87b492", "#356bc0", "#d99c53", "#8056c0", "#ce7666", "#288d95"];
        colors.clear();
        choices.replaceChildren();
        [...names].sort((a, b) => a.localeCompare(b)).forEach((name, i) => {
            colors.set(name, palette[i] || `hsl(${i * 137.5 % 360} 47% ${40 + i % 3 * 10}%)`);
            const label = document.createElement("label");
            const input = document.createElement("input");
            input.type = "checkbox";
            input.value = name;
            input.checked = !hidden.has(name);
            label.append(input, createTextElement("span", name));
            choices.append(label);
        });
        syncChoices();
    }

    function render() {
        if (!today) return;
        const view = views[chart];
        const custom = view.interval === "custom";
        const range = custom ? view.custom : chartWindow(chart, view.interval, view.page, today);
        document.getElementById("chartTitle").textContent = view.title;
        interval.value = view.interval;
        customRange.hidden = !custom;
        previous.hidden = next.hidden = custom;
        previous.disabled = custom || earliest >= range.start;
        next.disabled = custom || view.page === 0;
        toggle.hidden = chart !== "expenses";
        toggle.disabled = !colors.size;
        tooltip.hide();
        body.replaceChildren();
        redraw = null;
        if (custom) {
            if (startDate.value !== range.start) startDate.value = range.start;
            if (endDate.value !== range.end) endDate.value = range.end;
            if (!isValidDateInput(range.start) || !isValidDateInput(range.end) || range.start > range.end) {
                dates.textContent = "Custom Date Range";
                const message = range.start && range.end && range.start > range.end
                    ? "End Date must be on or after Start Date." : "Choose a valid Start Date and End Date.";
                const error = createTextElement("p", message, "chart-range-error");
                error.setAttribute("role", "alert");
                body.append(error);
                return;
            }
        }
        dates.textContent = formatDate(range.start) + " – " + formatDate(range.end);
        const rows = history.filter(row => row.Date >= range.start && row.Date <= range.end);
        if (chart === "expenses") {
            const { categories, total } = categoryBreakdown(rows, hidden);
            if (total > 0) renderExpenseRing(body, categories, total, colors, hidden.size > 0, tooltip);
            else body.append(createTextElement("p", hidden.size
                ? "No expenses for the selected categories in this period."
                : "No expenses recorded for this period.", "chart-empty"));
            return;
        }

        const step = chartStep(chart, range);
        const points = chartSeries(rows, chart, range, step);
        if (chart === "savings" && points.every(point => point.savings === null)) {
            body.append(createTextElement("p", "Savings rate is unavailable without income in this period.", "chart-empty"));
            return;
        }
        const types = chart === "net" ? ["income", "expenses", "proceeds"] : ["income", "expenses"];
        if (!rows.some(row => types.includes(getTransactionType(row)))) {
            const message = chart === "income" ? "No income or expenses recorded for this period."
                : "No cash activity recorded for this period.";
            body.append(createTextElement("p", message, "chart-empty"));
            return;
        }
        redraw = renderTrend(body, chart, points, step, tooltip);
        redraw();
    }

    for (const card of cards) {
        card.addEventListener("click", () => {
            chart = card.dataset.chart;
            for (const item of cards) item.setAttribute("aria-pressed", String(item === card));
            expandFilters(false);
            render();
            if (panel.getBoundingClientRect().bottom > window.innerHeight) {
                panel.scrollIntoView({ block: "start" });
            }
        });
    }
    interval.addEventListener("change", () => {
        const view = views[chart];
        if (interval.value === "custom" && !view.custom) {
            const { start, end } = chartWindow(chart, view.interval, view.page, today);
            view.custom = { start, end, interval: "custom" };
        }
        view.interval = interval.value;
        view.page = 0;
        render();
    });
    customRange.addEventListener("change", () => {
        views[chart].custom = { start: startDate.value, end: endDate.value, interval: "custom" };
        render();
    });
    previous.addEventListener("click", () => { views[chart].page++; render(); });
    next.addEventListener("click", () => { views[chart].page--; render(); });
    toggle.addEventListener("click", () => expandFilters(filters.hidden));
    choices.addEventListener("change", event => {
        const input = event.target;
        if (input.checked) hidden.delete(input.value);
        else hidden.add(input.value);
        syncChoices();
        render();
    });
    all.addEventListener("change", () => {
        hidden.clear();
        for (const input of choices.querySelectorAll("input")) {
            input.checked = all.checked;
            if (!all.checked) hidden.add(input.value);
        }
        syncChoices();
        render();
    });
    new ResizeObserver(() => redraw?.()).observe(body);

    return transactions => {
        today = getTodayDate();
        interval.disabled = false;
        history = transactions.filter(row => row.Date);
        earliest = history.reduce((min, row) => row.Date < min ? row.Date : min, today);
        buildChoices();
        render();
    };
}

// CSS conic gradients start at 12 o'clock and advance clockwise.
function expenseSliceAt(dx, dy, innerRadius, outerRadius, slices) {
    const distance = Math.hypot(dx, dy);
    if (distance < innerRadius || distance > outerRadius) return null;
    const turn = Math.atan2(dx, -dy) / (2 * Math.PI);
    const fraction = turn < 0 ? turn + 1 : turn;
    return slices.find(slice => fraction < slice.end);
}

function renderExpenseRing(body, categories, total, colors, filtered, tooltip) {
    const layout = createTextElement("div", "", "expense-breakdown");
    const ring = createTextElement("div", "", "expense-ring");
    const center = createTextElement("div", "", "expense-center");
    const amount = formatPeso(total / 100);
    center.style.setProperty("--amount-size", 232 / amount.length + "px");
    center.append(createTextElement("span", filtered ? "Selected expenses" : "Total expenses"),
        createTextElement("strong", amount));
    ring.append(center);
    const list = createTextElement("ul", "", "expense-legend");
    let used = 0;
    const stops = [];
    const slices = [];
    for (const { name, cents } of categories) {
        const color = colors.get(name);
        stops.push(`${color} ${used / total * 100}% ${(used + cents) / total * 100}%`);
        used += cents;
        const item = document.createElement("li");
        const dot = createTextElement("span", "", "chart-dot");
        dot.style.background = color;
        const share = cents / total * 100;
        const value = formatPeso(cents / 100);
        const percent = share > 0 && share < 0.1 ? "<0.1%" : Number(share.toFixed(1)) + "%";
        item.dataset.slice = slices.length;
        slices.push({
            end: used / total,
            title: name,
            rows: [
                ["Expenses", value, color],
                [filtered ? "Share of selection" : "Share of total", percent, color]
            ]
        });
        item.append(dot, createTextElement("span", name), createTextElement("strong", value),
            createTextElement("span", percent));
        list.append(item);
    }
    // The list also gives very small slices a full-size tap target.
    tooltip.bind(list, event => {
        const item = event.target.closest("li");
        if (item) tooltip.show(event, slices[item.dataset.slice]);
        else tooltip.hide();
    });
    tooltip.bind(ring, event => {
        const rect = ring.getBoundingClientRect();
        const radius = rect.width / 2;
        const slice = expenseSliceAt(event.clientX - rect.left - radius, event.clientY - rect.top - radius,
            center.getBoundingClientRect().width / 2, radius, slices);
        if (slice) tooltip.show(event, slice);
        else tooltip.hide();
    });
    ring.style.background = stops.length === 1 ? colors.get(categories[0].name) : `conic-gradient(${stops.join(",")})`;
    layout.append(ring, list);
    body.append(layout);
}

function chartTickLabel(key, step) {
    const [year, month, day] = key.split("-").map(Number);
    if (step === "year") return String(year);
    if (step === "quarter") return "Q" + Math.ceil(month / 3) + " ’" + String(year).slice(2);
    if (step === "month") return chartMonths[month - 1];
    return chartMonths[month - 1] + " " + day;
}

function chartScale(values) {
    const min = Math.min(0, ...values);
    const max = Math.max(0, ...values);
    const rough = (max - min || 1) / 4;
    const base = 10 ** Math.floor(Math.log10(rough));
    const step = [1, 2, 2.5, 5, 10].find(n => n * base >= rough) * base;
    const bottom = Math.floor(min / step);
    const top = max === min ? 4 : Math.ceil(max / step);
    return { bottom, top, step };
}

function chartMark(svg, tag, attributes, text) {
    const mark = document.createElementNS("http://www.w3.org/2000/svg", tag);
    for (const [key, value] of Object.entries(attributes)) mark.setAttribute(key, value);
    if (text !== undefined) mark.textContent = text;
    svg.append(mark);
    return mark;
}

function trendDetail(chart, point) {
    const title = formatDate(point.date) + (point.date === point.end ? "" : " – " + formatDate(point.end));
    if (chart === "income") {
        return { title, rows: [
            ["Income", formatPeso(point.income), chartColors.income],
            ["Expenses", formatPeso(point.expenses), chartColors.expenses]
        ] };
    }
    if (chart === "net") {
        return { title, rows: [["Net cash flow", formatPeso(point.net), chartColors.net]] };
    }
    const rate = point.savings === null ? "N/A (no income)" : point.savings.toFixed(2) + "%";
    return { title, rows: [["Savings rate", rate, chartColors.savings]] };
}

function renderTrend(body, chart, points, interval, tooltip) {
    const bars = chart === "income";
    const cash = chart === "net";
    const color = chartColors[chart];
    const legend = createTextElement("div", "", "trend-legend");
    const series = bars ? { income: "Income", expenses: "Expenses" } :
        cash ? { net: "Running total including loan proceeds" } : { savings: "Savings rate" };
    for (const [key, name] of Object.entries(series)) {
        const dot = createTextElement("span", "", "chart-dot");
        dot.style.background = chartColors[key];
        const label = document.createElement("span");
        label.append(dot, name);
        legend.append(label);
    }
    const plot = createTextElement("div", "", "trend-plot");
    const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
    const readout = createTextElement("p", "", "trend-readout");
    const last = points.length - 1;
    plot.tabIndex = 0;
    plot.setAttribute("role", "slider");
    plot.setAttribute("aria-label", "Inspect chart values by date");
    plot.setAttribute("aria-valuemin", "0");
    plot.setAttribute("aria-valuemax", last);
    svg.setAttribute("aria-hidden", "true");
    plot.append(svg);
    body.append(legend, plot, readout);

    const values = points.flatMap(point => Object.keys(series).map(key => point[key])).filter(v => v !== null);
    const { bottom, top, step } = chartScale(values);
    const compact = new Intl.NumberFormat("en-PH", { notation: "compact", maximumSignificantDigits: 3 });
    const ticks = [];
    for (let i = bottom; i <= top; i++) {
        const amount = compact.format(i * step);
        ticks.push({ value: i * step, label: chart === "savings" ? amount + "%" : "₱" + amount });
    }
    const left = Math.max(...ticks.map(tick => tick.label.length)) * 8 + 12;
    const plotTop = chart === "savings" ? 24 : 16;
    const y = value => plotTop + (198 - plotTop) * (top - value / step) / (top - bottom);
    let selected = last;
    let x, spacing, cursor, marker, detail;

    function inspect(index) {
        selected = Math.max(0, Math.min(last, index));
        const point = points[selected];
        detail = trendDetail(chart, point);
        const summary = detail.rows.map(([label, value]) => label + " " + value).join(" · ");
        readout.textContent = detail.title + " · " + summary;
        plot.setAttribute("aria-valuenow", selected);
        plot.setAttribute("aria-valuetext", readout.textContent);
        cursor.setAttribute("transform", `translate(${x(selected)} 0)`);
        if (marker) {
            marker.setAttribute("visibility", point[chart] === null ? "hidden" : "visible");
            marker.setAttribute("cx", x(selected));
            marker.setAttribute("cy", y(point[chart] ?? 0));
        }
    }

    function draw() {
        const width = plot.clientWidth;
        if (!width) return;
        svg.replaceChildren();
        const right = width - (bars ? 14 : 28);
        // The first line-chart label is centered on the first point, beside the lowest y-axis tick.
        const inset = bars ? left : left + 8;
        spacing = (right - inset) / (bars ? points.length : last || 1);
        x = i => last === 0 ? (right + inset) / 2 : inset + spacing * (bars ? i + 0.5 : i);
        for (const tick of ticks) {
            const row = y(tick.value);
            chartMark(svg, "line", { x1: left, x2: right, y1: row, y2: row, stroke: tick.value ? "#e6ece6" : "#bacbbe" });
            chartMark(svg, "text", { x: left - 9, y: row + 4, "text-anchor": "end" }, tick.label);
        }

        // Limit labels on narrow plots while keeping every point available for inspection.
        const capacity = Math.max(2, Math.floor((right - inset) / (cash ? 60 : 34)));
        const slots = Math.min(points.length, cash ? Math.min(10, capacity) : capacity);
        const showYear = interval === "month" && points[0].date.slice(0, 4) !== points[last].date.slice(0, 4);
        for (let i = 0; i < slots; i++) {
            const j = slots === 1 ? 0 : Math.round(i * last / (slots - 1));
            const date = points[j].date;
            const label = chartTickLabel(date, interval) + (showYear ? " ’" + date.slice(2, 4) : "");
            const lines = !cash && spacing < 55 ? label.split(" ") : [label];
            lines.forEach((line, n) => {
                chartMark(svg, "text", {
                    x: x(j), y: lines.length === 1 ? 222 : 213 + 17 * n,
                    "text-anchor": "middle", "font-size": spacing < 35 && !cash ? 10 : 12
                }, line);
            });
        }

        cursor = chartMark(svg, "g", {});
        chartMark(cursor, "line", { x1: 0, y1: 10, x2: 0, y2: 200, stroke: "#89a48f", "stroke-dasharray": "4 4" });
        if (bars) {
            const w = Math.min(36, spacing * 0.32);
            const gap = Math.min(2, spacing * 0.1);
            points.forEach((point, i) => {
                for (const key of ["income", "expenses"]) {
                    const value = point[key];
                    chartMark(svg, "rect", {
                        x: x(i) + (key === "income" ? -w - gap : gap), y: y(Math.max(0, value)),
                        width: w, height: Math.abs(y(0) - y(value)), rx: Math.min(4, w / 4), fill: chartColors[key]
                    });
                }
            });
        } else {
            // A missing savings rate is a gap. A zero rate is a plotted value.
            let path = "";
            points.forEach((p, i) => {
                if (p[chart] === null) return;
                const move = !i || points[i - 1][chart] === null;
                path += `${move ? "M" : "L"}${x(i)} ${y(p[chart])} `;
            });
            if (cash) {
                const gradient = chartMark(svg, "linearGradient", { id: "netFill", x2: "0", y2: "1" });
                chartMark(gradient, "stop", { offset: "0%", "stop-color": color, "stop-opacity": 0.25 });
                chartMark(gradient, "stop", { offset: "100%", "stop-color": color, "stop-opacity": 0.04 });
                chartMark(svg, "path", { d: path + `L${x(last)} ${y(0)} L${x(0)} ${y(0)} Z`, fill: "url(#netFill)" });
            }
            chartMark(svg, "path", { d: path, fill: "none", stroke: color, "stroke-width": 3, "stroke-linejoin": "round" });
            points.forEach((p, i) => {
                if (p[chart] === null || (cash && spacing < 16 && i !== last && i !== 0)) return;
                chartMark(svg, "circle", { cx: x(i), cy: y(p[chart]), r: 5, fill: color, stroke: "white", "stroke-width": 2 });
                if (!cash && spacing > 90 && Math.abs(p.savings) < 1000) {
                    chartMark(svg, "text", { x: x(i), y: y(p.savings) - 10, fill: color, "text-anchor": "middle" },
                        Number(p.savings.toFixed(1)) + "%");
                }
            });
            marker = chartMark(svg, "circle", { r: 6, fill: color, stroke: "white", "stroke-width": 2 });
        }
        inspect(selected);
    }

    function pointAt(event) {
        if (!spacing) return;
        const index = Math.round((event.clientX - plot.getBoundingClientRect().left - x(0)) / spacing);
        const i = Math.max(0, Math.min(last, index));
        if (i !== selected) inspect(i);
        tooltip.show(event, detail);
    }
    tooltip.bind(plot, pointAt);
    plot.addEventListener("blur", tooltip.hide);
    plot.addEventListener("keydown", event => {
        const keys = { ArrowLeft: selected - 1, ArrowDown: selected - 1,
            ArrowRight: selected + 1, ArrowUp: selected + 1, Home: 0, End: last };
        if (!(event.key in keys)) return;
        event.preventDefault();
        inspect(keys[event.key]);
        const rect = plot.getBoundingClientRect();
        const point = points[selected];
        const value = bars ? Math.max(point.income, point.expenses) : point[chart] ?? 0;
        tooltip.show({ clientX: rect.left + x(selected), clientY: rect.top + y(value) }, detail);
    });
    return draw;
}
