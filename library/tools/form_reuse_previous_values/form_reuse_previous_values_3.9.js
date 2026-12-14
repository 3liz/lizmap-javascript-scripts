/**
 * @license Mozilla Public License Version 2.0
 * Developed by the community for Lizmap Web Client 3.9.
 * It is not guaranteed to work with other versions of Lizmap Web Client.
 *
 * Reuse previous values in Lizmap editing forms ("serial data entry").
 *
 * Lizmap has no copy/paste between features. When many similar features must be
 * digitized (e.g. trees along a street), this script adds an option to the
 * "After saving" drop-down of the editing form:
 *     "Create a new feature (reuse these values)"
 * After a successful save, a new creation form is opened, pre-filled with the
 * values that were just entered. The user only has to draw the new geometry.
 *
 * - Values are stored in the browser (localStorage), per layer.
 * - The geometry is never reused. Excluded fields (ids, dates, authors, files...)
 *   are configured below.
 * - The series stops on Cancel, Reset, closing the editing panel, or when the
 *   form is closed without a successful save.
 */
(function () {
    // ------------------------------------------------------------------
    // Configuration
    // ------------------------------------------------------------------
    // Layers concerned: key = layer name as published in Lizmap
    // (the key of lizMap.config.layers), value = fields never reused.
    var LAYERS = {
        'my_layer': ['id', 'created_at', 'updated_at', 'author', 'photo']
    };
    var OPTION_LABEL = 'Create a new feature (reuse these values)';
    // Delay (ms) before reopening a creation form if Lizmap closed the form.
    var REOPEN_DELAY = 800;

    // ------------------------------------------------------------------
    var KEY_LAST = 'lizmap_reuse_values_';
    var KEY_DRAFT = 'lizmap_reuse_values_draft_';
    var FLAG = 'lizmap_reuse_values_chosen';    // option chosen in the open form
    var PENDING = 'lizmap_reuse_values_pending'; // next creation form to pre-fill

    var current = null;      // { form, layer }
    var lastSaved = 0;       // last save reported by Lizmap events
    var submittedAt = 0;     // last click on a submit button
    var eventsHooked = false;

    function futureSelect(form) {
        return form.querySelector('select[name="liz_future_action"]');
    }

    // Stops the series: no automatic reopening.
    function stopSeries() {
        submittedAt = 0;
        sessionStorage.removeItem(FLAG);
        sessionStorage.removeItem(PENDING);
        if (current) {
            var sel = futureSelect(current.form);
            var opt = sel && sel.querySelector('option[data-reuse]');
            if (opt && opt.selected) sel.selectedIndex = 0;
        }
    }

    // Buttons that stop the series (English and French labels/ids).
    var STOP_RE = /cancel|annul|reset|r[ée]initialis|close|ferm|stop|arr[eê]t|quit/i;
    function describe(el) {
        return [el.id, el.name, el.value, el.className, el.title, el.getAttribute('aria-label'), el.textContent]
            .filter(function (x) { return typeof x === 'string'; }).join(' ');
    }

    document.addEventListener('click', function (e) {
        var el = e.target && e.target.closest &&
            e.target.closest('button, input[type="submit"], input[type="reset"], input[type="button"], a');
        if (!el) return;
        var txt = describe(el);
        if (current && current.form.contains(el)) {
            if (el.type === 'reset' || STOP_RE.test(txt)) { stopSeries(); return; }
            if (el.type === 'submit') submittedAt = Date.now();
            return;
        }
        // Outside the form: closing the editing panel, stopping the edition...
        if (current || sessionStorage.getItem(PENDING)) {
            var inPanel = el.closest('#edition, #edition-form-container, #dock, #right-dock, #bottom-dock, #mini-dock');
            if (inPanel && STOP_RE.test(txt)) stopSeries();
        }
    }, true);

    // Returns { id, name, exclude } if the form belongs to a configured layer.
    function layerOf(form) {
        var input = form.querySelector('input[name="liz_layerId"]');
        var id = input ? input.value : '';
        if (!id || !window.lizMap) return null;
        var cfg = lizMap.getLayerConfigById(id);
        var name = cfg ? cfg[0] : null;
        if (!name || !(name in LAYERS)) return null;
        return { id: id, name: name, exclude: LAYERS[name] };
    }

    function isCreation(form) {
        var fid = form.querySelector('input[name="liz_featureId"]');
        return !fid || !fid.value;
    }

    function baseName(name) {
        var i = name.indexOf('[');
        return i > 0 ? name.slice(0, i) : name;   // date fields: "field[year]"...
    }

    function usable(el, layer) {
        if (!el.name || el.disabled) return false;
        if (el.name.indexOf('liz_') === 0 || el.name.indexOf('__JFORMS') === 0) return false;
        if (['hidden', 'file', 'submit', 'button', 'reset'].indexOf(el.type) !== -1) return false;
        return layer.exclude.indexOf(baseName(el.name)) === -1;
    }

    function collect(form, layer) {
        var data = {};
        Array.prototype.forEach.call(form.elements, function (el) {
            if (!usable(el, layer)) return;
            if (el.type === 'checkbox' || el.type === 'radio') {
                if (!(el.name in data)) data[el.name] = [];
                if (el.checked) data[el.name].push(el.value);
            } else if (el.tagName === 'SELECT' && el.multiple) {
                data[el.name] = Array.prototype.filter.call(el.options, function (o) { return o.selected; })
                    .map(function (o) { return o.value; });
            } else {
                data[el.name] = el.value;
            }
        });
        return data;
    }

    function restore(form, layer, data) {
        Array.prototype.forEach.call(form.elements, function (el) {
            if (!usable(el, layer) || !(el.name in data)) return;
            var val = data[el.name];
            if (el.type === 'checkbox' || el.type === 'radio') {
                el.checked = Array.isArray(val) && val.indexOf(el.value) !== -1;
            } else if (el.tagName === 'SELECT' && el.multiple) {
                Array.prototype.forEach.call(el.options, function (o) { o.selected = val.indexOf(o.value) !== -1; });
            } else {
                el.value = val;
            }
            el.dispatchEvent(new Event('change', { bubbles: true }));
        });
    }

    // Adds the option to "After saving". It uses the same value as the native
    // "create" option, so that the server accepts the submitted form.
    function addOption(form) {
        var sel = futureSelect(form);
        if (!sel || sel.querySelector('option[data-reuse]')) return null;
        var create = sel.querySelector('option[value="create"]');
        var opt = document.createElement('option');
        opt.value = create ? 'create' : sel.options[0].value;
        opt.textContent = OPTION_LABEL;
        opt.setAttribute('data-reuse', '1');
        sel.appendChild(opt);
        return opt;
    }

    function saveDraft() {
        if (!current) return;
        try {
            localStorage.setItem(KEY_DRAFT + current.layer.name,
                JSON.stringify(collect(current.form, current.layer)));
        } catch (e) { console.warn('[form_reuse_previous_values]', e); }
    }

    function syncFlag() {
        if (!current) return;
        var sel = futureSelect(current.form);
        var chosen = sel && sel.options[sel.selectedIndex];
        if (chosen && chosen.hasAttribute('data-reuse')) sessionStorage.setItem(FLAG, current.layer.id);
        else sessionStorage.removeItem(FLAG);
    }

    function prepare(form) {
        if (form.getAttribute('data-reuse-ready')) return;
        var layer = layerOf(form);
        if (!layer) return;
        form.setAttribute('data-reuse-ready', '1');
        current = { form: form, layer: layer };
        var opt = addOption(form);

        if (isCreation(form) && sessionStorage.getItem(PENDING) === layer.id) {
            sessionStorage.removeItem(PENDING);
            try {
                var data = JSON.parse(localStorage.getItem(KEY_LAST + layer.name) || 'null');
                if (data) restore(form, layer, data);
            } catch (e) { console.warn('[form_reuse_previous_values]', e); }
            if (opt) opt.selected = true;   // keep the series going
        }
        syncFlag();
        saveDraft();

        // Values are saved while typing: Lizmap does not always fire "submit".
        form.addEventListener('change', function (e) {
            if (e.target && e.target.name === 'liz_future_action') syncFlag();
            saveDraft();
        }, true);
        form.addEventListener('input', saveDraft, true);
        form.addEventListener('submit', function () { syncFlag(); saveDraft(); }, true);
    }

    // The form disappeared: reopen a creation form only after a successful save.
    function onFormClosed(closed) {
        var layer = closed.layer;
        if (sessionStorage.getItem(FLAG) !== layer.id) return;
        sessionStorage.removeItem(FLAG);
        var now = Date.now();
        if (!submittedAt || now - submittedAt > 15000) return;
        if (eventsHooked && (!lastSaved || now - lastSaved > 15000)) return;
        submittedAt = 0;
        var draft = localStorage.getItem(KEY_DRAFT + layer.name);
        if (draft) localStorage.setItem(KEY_LAST + layer.name, draft);
        sessionStorage.setItem(PENDING, layer.id);
        setTimeout(function () {
            if (document.querySelector('form[id^="jforms_view_edition"]')) return; // Lizmap reopened it
            try { lizMap.launchEdition(layer.id, null); }
            catch (e) { console.warn('[form_reuse_previous_values] cannot open the form', e); }
        }, REOPEN_DELAY);
    }

    function scan() {
        if (current && !document.body.contains(current.form)) {
            var closed = current;
            current = null;
            onFormClosed(closed);
        }
        var forms = document.querySelectorAll('form[id^="jforms_view_edition"]');
        for (var i = 0; i < forms.length; i++) prepare(forms[i]);
    }

    function hookEvents() {
        if (eventsHooked || !window.lizMap || !lizMap.events || !lizMap.events.on) return;
        lizMap.events.on({
            lizmapeditionfeaturecreated: function () { lastSaved = Date.now(); },
            lizmapeditionfeaturemodified: function () { lastSaved = Date.now(); }
        });
        eventsHooked = true;
    }
    hookEvents();
    document.addEventListener('DOMContentLoaded', hookEvents);

    new MutationObserver(scan).observe(document.documentElement, { childList: true, subtree: true });
    scan();
})();
