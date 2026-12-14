# Reuse previous values in editing forms

Lizmap has no copy/paste between features. When many similar features have to be
digitized (trees along a street, street furniture, signs...), the same values must
be typed again and again.

This script adds a new choice to the **"After saving"** drop-down of the editing form:

> **Create a new feature (reuse these values)**

After a successful save, a new creation form opens, **pre-filled with the values
that were just entered**. The user only draws the new geometry, adjusts what
differs, and saves again. The choice stays selected, so a whole series can be
entered quickly.

![Demo](demo.gif)

## Behaviour

* Values are stored in the browser (`localStorage`), per layer and per user/device.
* The geometry is never reused.
* Fields listed in the configuration (ids, dates, authors, files...) are never reused.
* Values are saved while typing, because Lizmap does not always fire the `submit` event.
* If Lizmap closes the form after saving, the script opens a new creation form itself
  with `lizMap.launchEdition(layerId, null)`.
* The series stops when the user clicks **Cancel** or **Reset**, closes the editing
  panel, or when the form is closed without a successful save.

## Installation

1. Copy `form_reuse_previous_values_3.9.js` into the `media/js/<project_name>/` folder
   of the repository (or `media/js/default/` for all projects of the repository).
2. Edit the configuration at the top of the file:

```js
// key = layer name as published in Lizmap, value = fields never reused
var LAYERS = {
    'trees': ['id', 'created_at', 'updated_at', 'author', 'photo'],
    'benches': ['id', 'install_date']
};
var OPTION_LABEL = 'Create a new feature (reuse these values)';
```

3. Make sure JavaScript is allowed for the repository in the Lizmap administration.

## Compatibility

Tested with Lizmap Web Client 3.9 and QGIS Server 3.40.
It relies on the editing form markup (`jforms_view_edition`, `liz_layerId`,
`liz_featureId`, `liz_future_action`) and on `lizMap.launchEdition`, which may change
in other versions.

## Limitations

* Values are kept in the browser only, they are not shared between users or devices.
* Fields whose default value is computed by QGIS (e.g. from the geometry) should be
  excluded, otherwise the reused value overrides the computed one.
* Stop buttons are detected by their id/label (English and French keywords).
