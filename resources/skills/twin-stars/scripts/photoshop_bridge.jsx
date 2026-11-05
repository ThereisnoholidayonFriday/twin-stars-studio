/* Executed only with a compiler-generated TWIN_STARS_JOB. Creates its own documents. */
(function (job) {
    var oldDialogs = app.displayDialogs, oldUnits = app.preferences.rulerUnits;
    var oldDoc = app.documents.length ? app.activeDocument : null;
    var owned = [], report = [], root = job.output + "/" + job.asset_id, stage = "initialize";
    var verification = {status: "pending", job_id: job.job_id, binding: job.binding || null, formats: {}};
    function out(s) { report.push(s); }
    function assert(ok, message) { if (!ok) throw new Error(message); }
    function writeReport(name) {
        var file = new File(job.output + "/" + name);
        file.encoding = "UTF-8";
        assert(file.open("w"), "Cannot write report");
        file.write(report.join("\n")); file.close();
    }
    function jsonEncode(value) {
        if (value === null || value === undefined) return "null";
        if (typeof value === "string") return '"' + value.replace(/[\\"\u0000-\u001f]/g, function (c) {
            if (c === "\\") return "\\\\";
            if (c === '"') return '\\"';
            var h = c.charCodeAt(0).toString(16); return "\\u" + ("0000" + h).slice(-4);
        }) + '"';
        if (typeof value === "number" || typeof value === "boolean") return String(value);
        var parts = [], k;
        if (value instanceof Array) {
            for (k = 0; k < value.length; k++) parts.push(jsonEncode(value[k]));
            return "[" + parts.join(",") + "]";
        }
        for (k in value) if (value.hasOwnProperty(k)) parts.push(jsonEncode(k) + ":" + jsonEncode(value[k]));
        return "{" + parts.join(",") + "}";
    }
    function writeVerification() {
        var file = new File(job.output + "/verification.json"); file.encoding = "UTF-8";
        assert(file.open("w"), "Cannot write structured verification");
        file.write(jsonEncode(verification)); file.close();
    }
    function findLayer(doc, id) {
        for (var g = 0; g < doc.layerSets.length; g++) {
            for (var n = 0; n < doc.layerSets[g].artLayers.length; n++) {
                if (doc.layerSets[g].artLayers[n].name === id) return doc.layerSets[g].artLayers[n];
            }
        }
        throw new Error("Layer missing: " + id);
    }
    function saveNative(doc, path, format) {
        var opts;
        if (format === "psd") opts = new PhotoshopSaveOptions();
        else opts = new LargeDocumentFormatSaveOptions();
        opts.layers = true; opts.embedColorProfile = true;
        doc.saveAs(new File(path), opts, true, Extension.LOWERCASE);
    }
    function png(doc, path) { doc.saveAs(new File(path), new PNGSaveOptions(), true, Extension.LOWERCASE); }
    function closeOwned(doc) { doc.close(SaveOptions.DONOTSAVECHANGES); }
    try {
        // Refuse replay over earlier output, including runs interrupted after saving a file.
        assert(!(new File(job.output + "/verification.txt")).exists, "Already verified; choose a new job directory");
        for (var f = 0; f < job.formats.length; f++) {
            assert(!(new File(root + "." + job.formats[f])).exists, "Output exists; never overwrite");
        }
        app.displayDialogs = DialogModes.NO;
        app.preferences.rulerUnits = Units.PIXELS;
        stage = "create document";
        var doc = app.documents.add(job.size[0], job.size[1], 72, job.asset_id,
            NewDocumentMode.RGB, DocumentFill.TRANSPARENT);
        owned.push(doc);
        var initial = doc.activeLayer, groups = {};
        for (var i = 0; i < job.layers.length; i++) {
            var spec = job.layers[i], layer;
            stage = "create group for " + spec.id + " index " + i;
            app.activeDocument = doc;
            if (!groups[spec.role]) {
                groups[spec.role] = doc.layerSets.add(); groups[spec.role].name = spec.role;
            }
            if (spec.type === "image") {
                stage = "open image " + spec.id;
                var src = app.open(new File(spec.path)); owned.push(src);
                stage = "duplicate image " + spec.id;
                layer = src.activeLayer.duplicate(doc, ElementPlacement.PLACEATBEGINNING);
                closeOwned(src); app.activeDocument = doc;
                layer.name = spec.id;
                layer.translate(spec.x - layer.bounds[0].as("px"), spec.y - layer.bounds[1].as("px"));
                layer.move(groups[spec.role], ElementPlacement.INSIDE);
            } else {
                stage = "create text " + spec.id;
                layer = groups[spec.role].artLayers.add(); layer.name = spec.id; layer.kind = LayerKind.TEXT;
                var text = layer.textItem;
                text.contents = spec.text; text.font = spec.font;
                assert(text.font === spec.font, "Font substituted: " + spec.font);
                text.size = new UnitValue(spec.font_size, "pt");
                text.position = [new UnitValue(spec.x, "px"), new UnitValue(spec.y, "px")];
                var color = new SolidColor(); color.rgb.hexValue = spec.color; text.color = color;
            }
        }
        initial.remove();
        stage = "save composite and native files";
        png(doc, root + "-composite.png");
        for (f = 0; f < job.formats.length; f++) saveNative(doc, root + "." + job.formats[f], job.formats[f]);
        closeOwned(doc);
        out("Photoshop " + app.version);
        out("File-operation verification only; visual quality and generated-image decomposition remain separate.");
        for (f = 0; f < job.formats.length; f++) {
            var format = job.formats[f];
            stage = "verify " + format;
            var proof = {reopened: false, text_edit: "not_applicable", product_move: false, person_hide: "not_applicable", original_intact: false};
            var reopened = app.open(new File(root + "." + format)); owned.push(reopened);
            assert(reopened.width.as("px") === job.size[0] && reopened.height.as("px") === job.size[1], "Wrong canvas size");
            for (i = 0; i < job.layers.length; i++) {
                spec = job.layers[i]; layer = findLayer(reopened, spec.id);
                assert(layer.bounds[2].as("px") > layer.bounds[0].as("px"), "Empty layer " + spec.id);
                if (spec.type === "text") {
                    assert(layer.kind === LayerKind.TEXT && layer.textItem.contents === spec.text.replace(/\n/g, "\r"), "Wrong native text " + spec.id);
                    layer.textItem.contents = spec.text + " [EDIT TEST]";
                    assert(layer.textItem.contents.indexOf("[EDIT TEST]") >= 0, "Text edit failed");
                    out(format + " editable text: " + spec.id);
                    proof.text_edit = true;
                }
                if (spec.role === "product") {
                    var before = layer.bounds[0].as("px"); layer.translate(12, 0);
                    assert(Math.abs(layer.bounds[0].as("px") - before - 12) < 1, "Product move failed");
                    out(format + " movable product: " + spec.id);
                    proof.product_move = true;
                }
                if (spec.role === "person") {
                    layer.visible = false; assert(!layer.visible, "Person hide failed");
                    out(format + " hideable person: " + spec.id);
                    proof.person_hide = true;
                }
            }
            png(reopened, root + "-" + format + "-edit-test.png");
            // Verification mutations never overwrite the native delivery file.
            closeOwned(reopened);
            var original = app.open(new File(root + "." + format)); owned.push(original);
            for (i = 0; i < job.layers.length; i++) {
                spec = job.layers[i]; layer = findLayer(original, spec.id);
                if (spec.type === "text") assert(layer.textItem.contents === spec.text.replace(/\n/g, "\r"), "Original text modified");
                if (spec.role === "person") assert(layer.visible, "Original person hidden");
            }
            closeOwned(original); out(format + " reopen verification PASS");
            proof.reopened = true; proof.original_intact = true; verification.formats[format] = proof;
        }
        verification.status = "pass"; writeVerification();
        writeReport("verification.txt");
    } catch (e) {
        // Do not rethrow into Photoshop's modal script-error dialog. The runner reads the failure report.
        out("FAILED: " + e.message + " line " + e.line + " stage " + stage); writeReport("verification-failed.txt");
        verification.status = "fail"; verification.error = e.message; writeVerification();
    } finally {
        for (var d = owned.length - 1; d >= 0; d--) { try { closeOwned(owned[d]); } catch (ignore) {} }
        app.preferences.rulerUnits = oldUnits; app.displayDialogs = oldDialogs;
        if (oldDoc) { try { app.activeDocument = oldDoc; } catch (ignoreOld) {} }
    }
})(TWIN_STARS_JOB);
