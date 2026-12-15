/**
 * @license Mozilla Public License Version 2.0
 * This script has been developed by the "community"
 * There isn't any guarantee that this script will work on another version of Lizmap Web Client.
 */

/**
 * Change the layers order from the layer tree
 *
 * - Adds a button next to "Expand all" / "Collapse all" in the layers panel.
 * - When it is active:
 *     - up and down arrows appear next to every layer and group;
 *     - a long press (about 0.3 s) on a layer or a group drags it, a dashed space shows
 *       where it will be dropped.
 *   An item moves within its group, as in QGIS. A group moves with all its content.
 * - Another button restores the order of the project.
 *
 * When an item moves over a sibling, only the layers of these two items exchange their order:
 * the other layers, the layers hidden from the layer tree and a custom layers order defined
 * in the QGIS project are kept. The map, the print and the popups follow the new order.
 *
 * Requirement: the "single WMS" option of the Lizmap plugin must be disabled
 * (with "single WMS" the script does nothing).
 *
 * The script uses internal properties of Lizmap (_items, _layerOrder, _parentGroupState).
 * It checks them at startup and does nothing if they are missing.
 *
 * Event triggered on every change: lizMap.events 'layerorderchanged'
 */
(function () {
    let started = false;

    /**
     * Install the feature when the Lizmap state and the layer tree are ready.
     */
    function init() {
        if (started) return;
        const ml = lizMap.mainLizmap;
        const treeview = document.querySelector('lizmap-treeview');
        // The layer tree must be ready (in LWC 3.9 it is defined during 'uicreated'):
        // otherwise try again on 'treecreated' or when the element is defined
        if (!ml || !ml.state || !treeview || typeof treeview._onChange !== 'function') return;
        started = true;

        const treeRoot = ml.state.layerTree;       // layer tree (LayerTreeGroupState)
        const mapRoot = ml.state.rootMapGroup;     // map state (MapGroupState)

        // With "single WMS", the map is one image built once at startup:
        // the layer tree and the print would not match the map.
        if (ml.state.map && ml.state.map.singleWMSLayer) {
            console.warn('layer-order: disabled, the project uses the "single WMS" option');
            return;
        }

        // Internal properties used by the script: if a future version of Lizmap
        // changes them, the script does nothing instead of throwing errors.
        const apiOk = treeRoot && mapRoot
            && Array.isArray(treeRoot._items) && Array.isArray(mapRoot._items)
            && typeof treeRoot.findTreeLayersAndGroups === 'function'
            && typeof mapRoot.findExplodedMapLayers === 'function'
            && typeof mapRoot.findMapLayers === 'function'
            && typeof mapRoot.findMapLayersAndGroups === 'function'
            && typeof treeview._onChange === 'function'
            && mapRoot.findExplodedMapLayers().every((l) => Number.isInteger(l._layerOrder))
            && treeRoot.findTreeLayersAndGroups().every((i) => '_parentGroupState' in i);
        if (!apiOk) {
            console.warn('layer-order: disabled, this version of Lizmap is not supported');
            return;
        }

        // =====================================================================
        // State
        // =====================================================================
        const isMoveable = (item) => item && (item.type === 'layer' || item.type === 'group');

        /**
         * Layer tree item (layer or group) with this name.
         * @param {string} name - Layer or group name
         * @returns {?object} The layer tree item, null if not found
         */
        function treeItemByName(name) {
            return treeRoot.findTreeLayersAndGroups().find((i) => i.name === name) || null;
        }

        /**
         * Index name -> layer tree item, to build once per rendering.
         * @returns {Map<string, object>} The layer tree items
         */
        function treeIndex() {
            return new Map(treeRoot.findTreeLayersAndGroups().map((i) => [i.name, i]));
        }

        /**
         * Layers and groups of the same group, in the current order.
         * @param {object} item - Layer tree item
         * @returns {object[]} The siblings, the item included
         */
        function siblingsOf(item) {
            const parent = item._parentGroupState;
            return parent ? parent._items.filter(isMoveable) : [];
        }

        /**
         * OpenLayers layer created by Lizmap for a layer of the project.
         * @param {string} name - Layer name
         * @returns {?object} The OpenLayers layer, null if not found
         */
        function olLayerByName(name) {
            return ml.map.getAllLayers().find((l) => l.get('name') === name) || null;
        }

        /**
         * Swap two items of an array.
         * @param {Array} arr - The array
         * @param {object} a - First item
         * @param {object} b - Second item
         * @returns {boolean} false if an item is not in the array
         */
        function swap(arr, a, b) {
            const i = arr.indexOf(a);
            const j = arr.indexOf(b);
            if (i < 0 || j < 0) return false;
            arr[i] = b;
            arr[j] = a;
            return true;
        }

        /**
         * Layer states drawn for a map item, "group as layer" groups exploded.
         * @param {object} mapItem - Map layer or map group
         * @returns {object[]} The layer states, without the layers unknown in the layers order
         */
        function explodedLayersOf(mapItem) {
            let layers = [];
            if (typeof mapItem.findExplodedMapLayers === 'function') {
                layers = mapItem.findExplodedMapLayers();
            } else if (mapItem.itemState && typeof mapItem.itemState.findLayers === 'function') {
                layers = mapItem.itemState.findLayers();
            } else if (mapItem.itemState) {
                layers = [mapItem.itemState];
            }
            return layers.filter((l) => Number.isInteger(l._layerOrder) && l._layerOrder >= 0);
        }

        /**
         * Draw the layers of an item above the layers of another one: only the orders
         * of the layers of the two items are exchanged.
         * @param {object} upper - Map item to draw above
         * @param {object} lower - Map item to draw below
         */
        function drawAbove(upper, lower) {
            const byOrder = (a, b) => a._layerOrder - b._layerOrder;
            const layers = explodedLayersOf(upper).sort(byOrder).concat(explodedLayersOf(lower).sort(byOrder));
            const orders = layers.map((l) => l._layerOrder).sort((a, b) => a - b);
            layers.forEach((l, i) => { l._layerOrder = orders[i]; });
        }

        // zIndex given by Lizmap at startup, from the highest to the lowest.
        // The same values are given again in the new order: base layers,
        // external groups and tools, computed from their min and max, keep their place.
        const zSlots = mapRoot.findMapLayers()
            .map((m) => olLayerByName(m.name))
            .filter((ol) => ol && typeof ol.getZIndex() === 'number')
            .map((ol) => ol.getZIndex())
            .sort((a, b) => b - a);

        /**
         * "Group as layer" groups: their order is computed again from their layers.
         */
        function resetGroupsAsLayerOrder() {
            for (const mapLayer of mapRoot.findMapLayers()) {
                if (mapLayer.itemState && typeof mapLayer.itemState.findLayers === 'function') {
                    mapLayer.itemState._layerOrder = -1;
                }
            }
        }

        /**
         * Apply the layers order of the state to the map (zIndex) and notify.
         */
        function applyOrder() {
            resetGroupsAsLayerOrder();
            const mapLayers = mapRoot.findMapLayers();
            mapLayers
                .map((m) => ({ m, ol: olLayerByName(m.name) }))
                .filter(({ m, ol }) => ol && Number.isInteger(m.layerOrder) && m.layerOrder >= 0)
                .sort((a, b) => a.m.layerOrder - b.m.layerOrder)
                .forEach(({ ol }, i) => {
                    if (i < zSlots.length) ol.setZIndex(zSlots[i]);
                });

            // Event for other scripts, with the same mechanism as the Lizmap events
            if (lizMap.events && typeof lizMap.events.triggerEvent === 'function') {
                lizMap.events.triggerEvent('layerorderchanged', {
                    layers: mapLayers.slice().sort((a, b) => a.layerOrder - b.layerOrder).map((m) => m.name),
                });
            }
        }

        /**
         * Render the Lizmap layer tree again and update the arrows.
         */
        function refreshTree() {
            if (typeof treeview._onChange === 'function') treeview._onChange();
            decorate();
        }

        /**
         * Move an item by one position, in the layer tree and in the map state.
         * @param {object} item - Layer tree item
         * @param {number} dir - -1 = up, 1 = down
         * @returns {boolean} true if the item moved
         */
        function step(item, dir) {
            const sibs = siblingsOf(item);
            const other = sibs[sibs.indexOf(item) + dir];
            if (!other) return false;
            const parent = item._parentGroupState;
            const mapGroup = parent.mapItemState;
            if (!mapGroup || !mapGroup._items.includes(item.mapItemState) || !mapGroup._items.includes(other.mapItemState)) {
                console.warn('layer-order: cannot move', item.name);
                return false;
            }
            swap(parent._items, item, other);
            swap(mapGroup._items, item.mapItemState, other.mapItemState);
            if (dir > 0) {
                drawAbove(other.mapItemState, item.mapItemState);
            } else {
                drawAbove(item.mapItemState, other.mapItemState);
            }
            return true;
        }

        /**
         * Move an item to a position among its siblings and apply the new order.
         * @param {string} name - Layer or group name
         * @param {number} index - New position (0 = top)
         * @returns {boolean} true if the order changed
         */
        function moveTo(name, index) {
            const item = treeItemByName(name);
            if (!isMoveable(item)) return false;
            let current = siblingsOf(item).indexOf(item);
            let moved = false;
            while (current !== index) {
                const dir = index > current ? 1 : -1;
                if (!step(item, dir)) break;
                current += dir;
                moved = true;
            }
            if (moved) {
                applyOrder();
                refreshTree();
            }
            return moved;
        }

        /**
         * Move an item up or down by one position and apply the new order.
         * @param {string} name - Layer or group name
         * @param {number} dir - -1 = up, 1 = down
         * @returns {boolean} true if the order changed
         */
        function move(name, dir) {
            const item = treeItemByName(name);
            if (!isMoveable(item)) return false;
            return moveTo(name, siblingsOf(item).indexOf(item) + dir);
        }

        // ---------- Restore the order of the project ----------
        const snapshot = (() => {
            const groups = new Set([treeRoot, mapRoot]);
            treeRoot.findTreeLayersAndGroups().filter((i) => i._items).forEach((g) => groups.add(g));
            mapRoot.findMapLayersAndGroups().filter((i) => i._items).forEach((g) => groups.add(g));
            const items = new Map([...groups].map((g) => [g, [...g._items]]));
            const orders = new Map(mapRoot.findExplodedMapLayers().map((s) => [s, s._layerOrder]));
            const zIndexes = new Map(ml.map.getAllLayers().map((l) => [l, l.getZIndex()]));
            return { items, orders, zIndexes };
        })();

        /**
         * Put the items known at startup back in their order, the items added later keep their position.
         * @param {object} group - Layer tree group or map group
         * @param {Array} original - The items of the group at startup
         */
        function restoreItems(group, original) {
            const known = new Set(original);
            const current = group._items;
            const slots = [];
            current.forEach((it, i) => { if (known.has(it)) slots.push(i); });
            const ordered = original.filter((it) => current.includes(it));
            const result = current.slice();
            slots.forEach((pos, k) => { result[pos] = ordered[k]; });
            group._items = result;
        }

        /**
         * Restore the order of the project (layer tree, print, map).
         */
        function reset() {
            snapshot.items.forEach((arr, g) => restoreItems(g, arr));
            snapshot.orders.forEach((o, s) => { s._layerOrder = o; });
            resetGroupsAsLayerOrder();
            snapshot.zIndexes.forEach((z, l) => l.setZIndex(z));
            refreshTree();
            if (lizMap.events && typeof lizMap.events.triggerEvent === 'function') {
                lizMap.events.triggerEvent('layerorderchanged', { reset: true });
            }
        }

        // =====================================================================
        // Style
        // =====================================================================
        const style = document.createElement('style');
        style.textContent = `
      /* Arrows: same frame as the "info" icon of the layer tree */
      lizmap-treeview .lo-arrow {
        display: inline-flex; align-items: center; justify-content: center;
        width: 14px; height: 14px; box-sizing: content-box;
        border: 1px solid gray; border-radius: 5px;
        color: #555; cursor: pointer; margin-left: 2px;
      }
      lizmap-treeview .lo-arrow svg { width: 10px; height: 10px; display: block; }
      lizmap-treeview .lo-arrow:hover:not(.lo-disabled) { background: #e9ecef; color: #000; }
      lizmap-treeview .lo-arrow.lo-disabled { opacity: .3; cursor: default; }
      lizmap-treeview:not(.lo-edit) .lo-arrow { display: none; }

      /* Drag */
      lizmap-treeview.lo-edit, body.lo-noselect { user-select: none; -webkit-user-select: none; }
      lizmap-treeview.lo-edit li[data-testid] > div:not(.expandable),
      lizmap-treeview.lo-edit li[data-testid] > div:not(.expandable) label { cursor: move; }
      lizmap-treeview.lo-dragging, lizmap-treeview.lo-dragging * { cursor: move !important; }
      lizmap-treeview li.lo-pressing > div:not(.expandable) { background: rgba(13,110,253,.12); border-radius: 4px; }
      /* The dragged item leaves the tree but keeps its width:
         the panel, sized by its content, does not resize */
      lizmap-treeview li.lo-dragged {
        height: 0 !important; overflow: hidden; visibility: hidden;
        margin: 0 !important; padding: 0 !important; border: 0 !important;
      }

      /* Where the dragged item will be dropped */
      lizmap-treeview li.lo-gap-before::before,
      lizmap-treeview li.lo-gap-after::after {
        content: ''; display: block; box-sizing: border-box;
        height: var(--lo-gap, 26px); margin: 2px 0;
        border: 2px dashed var(--bs-primary, #0d6efd); border-radius: 4px;
        background: rgba(13,110,253,.06);
      }

      /* Copy of the dragged item following the pointer */
      .lo-ghost {
        position: fixed; z-index: 10000; pointer-events: none;
        background: #fff; border: 1px solid var(--bs-primary, #0d6efd); border-radius: 4px;
        box-shadow: 0 6px 16px rgba(0,0,0,.25); opacity: .95;
        display: flex; align-items: center; padding: 2px 6px; cursor: move;
        font-size: inherit; list-style: none;
      }
      .lo-ghost .layer-actions, .lo-ghost .loading { display: none !important; }

      #layer-order-toggle.active { background-color: var(--bs-primary, #0d6efd); }
      #layer-order-reset { display: none; }
      #layer-order-reset.visible { display: inline-block; }
    `;
        document.head.appendChild(style);

        // =====================================================================
        // Buttons in the header of the layers panel
        // =====================================================================
        const actions = document.getElementById('switcher-layers-actions');
        const foldAll = document.getElementById('layers-fold-all');

        const toggleBtn = document.createElement('button');
        toggleBtn.id = 'layer-order-toggle';
        toggleBtn.className = foldAll ? foldAll.className : 'btn btn-sm';
        toggleBtn.title = 'Change the layers order';
        toggleBtn.innerHTML = '<i class="icon-resize-vertical icon-white"></i>';

        const resetBtn = document.createElement('button');
        resetBtn.id = 'layer-order-reset';
        resetBtn.className = foldAll ? foldAll.className : 'btn btn-sm';
        resetBtn.title = 'Restore the layers order of the project';
        resetBtn.innerHTML = '<i class="icon-refresh icon-white"></i>';

        // Spaces between the buttons, as in the Lizmap template (text between inline-blocks)
        if (foldAll) foldAll.after(' ', toggleBtn, ' ', resetBtn);
        else if (actions) actions.append(' ', toggleBtn, ' ', resetBtn);

        toggleBtn.addEventListener('click', () => {
            const on = !treeview.classList.contains('lo-edit');
            treeview.classList.toggle('lo-edit', on);
            toggleBtn.classList.toggle('active', on);
            resetBtn.classList.toggle('visible', on);
            if (!on) cancelDrag();
            decorate();
        });
        resetBtn.addEventListener('click', reset);

        // =====================================================================
        // Arrows next to the layers and groups
        // =====================================================================
        // The layer tree is rendered by Lizmap (lit-html): the arrows are
        // added or updated after every rendering.
        // The layer name is in the data-testid attribute set by components/Treeview.js on every <li>
        const liByName = (name) => [...treeview.querySelectorAll('li[data-testid]')].find((li) => li.dataset.testid === name);
        const liIndex = () => new Map([...treeview.querySelectorAll('li[data-testid]')].map((li) => [li.dataset.testid, li]));
        // The row of the item: the first <div> can be the "expand" triangle
        const rowOf = (li) => li.querySelector(':scope > div:not(.expandable)');

        const svg = (d) => `<svg viewBox="0 0 10 10" aria-hidden="true"><path d="${d}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>`;
        const SVG_UP = svg('M2 6.5 L5 3.5 L8 6.5');
        const SVG_DOWN = svg('M2 3.5 L5 6.5 L8 3.5');

        /**
         * Add or update the up/down arrows next to every layer and group.
         */
        function decorate() {
            if (!treeview.classList.contains('lo-edit')) return;
            const index = treeIndex();
            treeview.querySelectorAll('li[data-testid]').forEach((li) => {
                const item = index.get(li.dataset.testid);
                const row = rowOf(li);
                const bar = row && row.querySelector(':scope > .node > .layer-actions');
                if (!isMoveable(item) || !bar) return;

                let up = bar.querySelector(':scope > .lo-up');
                let down = bar.querySelector(':scope > .lo-down');
                if (!up) {
                    up = document.createElement('i');
                    up.className = 'lo-arrow lo-up';
                    up.setAttribute('role', 'button');
                    up.tabIndex = 0;
                    up.dataset.dir = '-1';
                    up.title = 'Move up';
                    up.innerHTML = SVG_UP;
                    down = document.createElement('i');
                    down.className = 'lo-arrow lo-down';
                    down.setAttribute('role', 'button');
                    down.tabIndex = 0;
                    down.dataset.dir = '1';
                    down.title = 'Move down';
                    down.innerHTML = SVG_DOWN;
                    const info = bar.querySelector(':scope > .icon-info-sign');
                    if (info) info.before(up, down);
                    else bar.append(up, down);
                }
                const sibs = siblingsOf(item);
                const idx = sibs.indexOf(item);
                up.classList.toggle('lo-disabled', idx <= 0);
                down.classList.toggle('lo-disabled', idx < 0 || idx >= sibs.length - 1);
                up.setAttribute('aria-disabled', String(up.classList.contains('lo-disabled')));
                down.setAttribute('aria-disabled', String(down.classList.contains('lo-disabled')));
            });
        }

        // One listener for all the arrows: the layer is read from the DOM on click,
        // because lit-html reuses the elements between renderings
        treeview.addEventListener('click', (e) => {
            if (suppressClick) {
                // click ending a drag: it must not check or uncheck the layer
                suppressClick = false;
                e.preventDefault();
                e.stopPropagation();
                return;
            }
            const arrow = e.target.closest('.lo-arrow');
            if (!arrow) return;
            e.preventDefault();
            e.stopPropagation();
            if (arrow.classList.contains('lo-disabled')) return;
            const li = arrow.closest('li[data-testid]');
            if (li) move(li.dataset.testid, parseInt(arrow.dataset.dir, 10));
        }, true);

        // Keyboard: Enter or Space on an arrow
        treeview.addEventListener('keydown', (e) => {
            if (e.key !== 'Enter' && e.key !== ' ') return;
            const arrow = e.target.closest('.lo-arrow');
            if (!arrow) return;
            e.preventDefault();
            if (arrow.classList.contains('lo-disabled')) return;
            const li = arrow.closest('li[data-testid]');
            if (!li) return;
            const name = li.dataset.testid;
            const dir = parseInt(arrow.dataset.dir, 10);
            if (move(name, dir)) {
                // after the rendering, the focus stays on the same arrow of the moved item
                const sel = dir < 0 ? '.lo-up' : '.lo-down';
                requestAnimationFrame(() => liByName(name)?.querySelector(sel)?.focus());
            }
        });

        // =====================================================================
        // Drag: long press, move, release
        // =====================================================================
        const HOLD_MS = 300;     // duration of the press before dragging the item
        const MOVE_TOL = 6;      // px: a move before the end of the press is not a drag
        let press = null;        // press in progress, not yet a drag
        let drag = null;         // drag in progress
        let suppressClick = false;

        /**
         * First scrollable parent of the element.
         * @param {HTMLElement} el - The element
         * @returns {?HTMLElement} The scrollable parent, null if none
         */
        function scrollParent(el) {
            for (let p = el.parentElement; p; p = p.parentElement) {
                const oy = getComputedStyle(p).overflowY;
                if ((oy === 'auto' || oy === 'scroll') && p.scrollHeight > p.clientHeight) return p;
            }
            return null;
        }

        /**
         * Remove the drop space from the layer tree.
         */
        function clearGap() {
            treeview.querySelectorAll('.lo-gap-before, .lo-gap-after')
                .forEach((el) => el.classList.remove('lo-gap-before', 'lo-gap-after'));
        }

        /**
         * Cancel the press or the drag in progress and clean the interface.
         */
        function cancelDrag() {
            if (press) {
                clearTimeout(press.timer);
                press.li.classList.remove('lo-pressing');
            }
            press = null;
            if (drag) {
                cancelAnimationFrame(drag.raf);
                drag.ghost.remove();
            }
            drag = null;
            treeview.classList.remove('lo-dragging');
            document.body.classList.remove('lo-noselect');
            treeview.querySelectorAll('.lo-dragged, .lo-pressing')
                .forEach((el) => el.classList.remove('lo-dragged', 'lo-pressing'));
            clearGap();
        }

        treeview.addEventListener('pointerdown', (e) => {
            if (!treeview.classList.contains('lo-edit') || e.button !== 0) return;
            // no drag from the checkbox, the arrows, the icons, the triangle or the legend
            if (e.target.closest('input, .layer-actions, .expandable, ul.symbols, a')) return;
            const li = e.target.closest('li[data-testid]');
            const row = li && rowOf(li);
            if (!row || !row.contains(e.target)) return;
            const item = treeItemByName(li.dataset.testid);
            if (!isMoveable(item)) return;

            cancelDrag();
            li.classList.add('lo-pressing');
            press = {
                li, item, x: e.clientX, y: e.clientY, pointerId: e.pointerId,
                timer: setTimeout(startDrag, HOLD_MS),
            };
        });

        /**
         * Start the drag after the long press: copy following the pointer and drop space.
         */
        function startDrag() {
            if (!press) return;
            const { li, item, x, y, pointerId } = press;
            press = null;
            li.classList.remove('lo-pressing');

            // Copy of the row following the pointer
            const row = rowOf(li);
            const r = row.getBoundingClientRect();
            const ghost = document.createElement('div');
            ghost.className = 'lo-ghost';
            const node = row.querySelector(':scope > .node');
            const icon = node && node.querySelector('img.legend');
            const label = node && node.querySelector('label');
            if (icon) ghost.appendChild(icon.cloneNode(true));
            const text = document.createElement('span');
            text.style.marginLeft = '6px';
            text.style.fontWeight = item.type === 'group' ? 'bold' : '';
            text.textContent = (label && label.textContent.trim()) || item.name;
            ghost.appendChild(text);
            ghost.style.width = Math.max(r.width, 120) + 'px';
            ghost.style.height = r.height + 'px';
            document.body.appendChild(ghost);

            const sibs = siblingsOf(item);
            drag = {
                item, ghost,
                from: sibs.indexOf(item),
                index: sibs.indexOf(item),
                others: sibs.filter((s) => s !== item),
                dx: x - r.left, dy: y - r.top,
                x, y,
                scroller: scrollParent(treeview),
                raf: 0,
            };
            treeview.style.setProperty('--lo-gap', Math.round(r.height) + 'px');
            treeview.classList.add('lo-dragging');
            document.body.classList.add('lo-noselect');
            if (window.getSelection) window.getSelection().removeAllRanges();
            li.classList.add('lo-dragged');   // the item leaves the tree...
            updateDrag();                      // ...and the drop space appears in its place
            try { treeview.setPointerCapture(pointerId); } catch { /* the pointer may already be released */ }
            autoScroll();
        }

        /**
         * Vertical area of a layer tree item, children included, drop space excluded.
         * @param {HTMLElement} li - The <li> element of the item
         * @returns {{top: number, bottom: number}} Vertical limits in pixels
         */
        function blockOf(li) {
            const row = rowOf(li);
            const top = (row || li).getBoundingClientRect().top;
            let bottom = li.getBoundingClientRect().bottom;
            if (li.classList.contains('lo-gap-after')) {
                bottom -= parseFloat(getComputedStyle(li, '::after').height) + 4 || 0;
            }
            return { top, bottom };
        }

        /**
         * Update the position of the dragged copy and of the drop space.
         */
        function updateDrag() {
            if (!drag) return;
            drag.ghost.style.left = (drag.x - drag.dx) + 'px';
            drag.ghost.style.top = (drag.y - drag.dy) + 'px';

            // drop position among the siblings (the dragged item excluded)
            const lis = liIndex();
            let index = 0;
            for (const other of drag.others) {
                const oli = lis.get(other.name);
                if (!oli) continue;
                const b = blockOf(oli);
                if (drag.y > (b.top + b.bottom) / 2) index++;
            }
            drag.index = index;

            clearGap();
            if (index < drag.others.length) lis.get(drag.others[index].name)?.classList.add('lo-gap-before');
            else if (drag.others.length) lis.get(drag.others[drag.others.length - 1].name)?.classList.add('lo-gap-after');
        }

        /**
         * Scroll the panel while the pointer stays near its top or bottom.
         */
        function autoScroll() {
            if (!drag) return;
            const sc = drag.scroller;
            if (sc) {
                const r = sc.getBoundingClientRect();
                let delta = 0;
                if (drag.y < r.top + 30) delta = -10;
                else if (drag.y > r.bottom - 30) delta = 10;
                if (delta) {
                    sc.scrollTop += delta;
                    updateDrag();
                }
            }
            drag.raf = requestAnimationFrame(autoScroll);
        }

        treeview.addEventListener('pointermove', (e) => {
            if (press) {
                // a move before the end of the press: not a drag
                if (Math.hypot(e.clientX - press.x, e.clientY - press.y) > MOVE_TOL) cancelDrag();
                return;
            }
            if (!drag) return;
            e.preventDefault();
            drag.x = e.clientX;
            drag.y = e.clientY;
            updateDrag();
        });

        /**
         * End the drag and apply the move.
         * @param {Event} e - Release or cancel event
         */
        function endDrag(e) {
            if (press) { cancelDrag(); return; }   // a simple click: handled by Lizmap
            if (!drag) return;
            const { item, from, index } = drag;
            cancelDrag();
            suppressClick = true;
            setTimeout(() => { suppressClick = false; }, 0);
            if (e.type === 'pointerup' && index !== from) moveTo(item.name, index);
        }
        treeview.addEventListener('pointerup', endDrag);
        treeview.addEventListener('pointercancel', endDrag);
        document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && drag) cancelDrag(); });
        // no native drag of the legend images while ordering
        treeview.addEventListener('dragstart', (e) => {
            if (treeview.classList.contains('lo-edit')) e.preventDefault();
        });

        let scheduled = false;
        new MutationObserver(() => {
            if (scheduled) return;
            scheduled = true;
            requestAnimationFrame(() => { scheduled = false; decorate(); });
        }).observe(treeview, { childList: true, subtree: true });

        // For tests and debugging from the console
        window.lizLayerOrder = { move, moveTo, reset };
    }

    lizMap.events.on({ uicreated: init, treecreated: init });
    if (window.customElements) {
        window.customElements.whenDefined('lizmap-treeview').then(() => requestAnimationFrame(init));
    }
})();
