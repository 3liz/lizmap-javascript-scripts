## Change the layers order from the layer tree

* Adds a button next to *Expand all* / *Collapse all* in the layers panel to change the layers order
* When it is active:
  * up and down arrows appear next to every layer and group
  * a long press (about 0.3 s) on a layer or a group drags it, a dashed space shows where it will be dropped
    (*Escape* cancels)
* A layer or a group moves within its group, as in QGIS. A group moves with all its content.
* The map, the print and the popups follow the new order
* Another button restores the order of the project

![demo](demo.gif)

### How the order changes

When an item moves over a sibling, only the layers of these two items exchange their order. The other layers keep
their order, including the layers hidden from the layer tree and a custom layers order defined in the QGIS project.

### Requirements

* The *single WMS* option of the Lizmap plugin must be disabled: with it, the script does nothing
  (the map is a single image built at startup)
* The script uses internal properties of Lizmap Web Client. It checks them at startup and does nothing,
  with a message in the browser console, if they are missing.

### For other scripts

The script triggers the `layerorderchanged` event on every change:

```js
lizMap.events.on({
    layerorderchanged: (evt) => {
        // evt.layers: layer names from top to bottom, or evt.reset: true
        console.log(evt);
    }
});
```

### Tests

Tested on Lizmap Web Client 3.9.10, on demo.lizmap.com, and with the JavaScript unit test data of Lizmap Web Client
3.9.10 and `master` (December 2026).
