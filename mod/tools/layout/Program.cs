using System.Text.Json;
using ValveKeyValue;
using ValveResourceFormat;
using ValveResourceFormat.ResourceTypes;

// dump <file>...                             prints compiled layouts as XML
// tree <file>                                prints the raw layout tree as JSON
// new <any.vxml_c> <out.laco> <style>...        writes a layout with one empty panel and these styles
// hook <in.vxml_c> <out.laco> <style> <script>   adds a style and a script, writes the new layout block
switch (args[0]) {
	case "dump":
		foreach (var f in args.Skip(1)) {
			using var r = Open(f);
			Console.WriteLine($"##### {Path.GetFileName(f)}\n{r.DataBlock}");
		}
		break;
	case "tree": {
		using var r = Open(args[1]);
		Console.WriteLine(JsonSerializer.Serialize(Plain(Laco(r).Data.Root), new JsonSerializerOptions { WriteIndented = true }));
		break;
	}
	case "new": {
		using var r = Open(args[1]);
		var laco = Laco(r);
		var children = laco.Data.Root["m_AST"]["m_pRoot"]["vecChildren"];
		children.Clear();
		foreach (var style in args.Skip(3)) Put(children, "STYLES", 0, Include(style));
		var panel = KVObject.ListCollection();
		panel.Add("eType", "PANEL");
		panel.Add("name", "Panel");
		panel.Add("vecChildren", KVObject.Array([Attribute("class", "CoachRoot"), Attribute("hittest", "false")]));
		panel.Add("sourceLineColumn", Line());
		children.Add(panel);
		using var o = File.Create(args[2]);
		laco.Serialize(o);
		break;
	}
	case "hook": {
		using var r = Open(args[1]);
		var laco = Laco(r);
		var children = laco.Data.Root["m_AST"]["m_pRoot"]["vecChildren"];
		Put(children, "STYLES", 0, Include(args[3]));
		Put(children, "SCRIPTS", 1, Include(args[4]));
		using var o = File.Create(args[2]);
		laco.Serialize(o);
		break;
	}
}

static BinaryKV3 Laco(Resource r) => (BinaryKV3)r.GetBlockByType(BlockType.LaCo)!;

static Resource Open(string path) {
	var r = new Resource();
	r.Read(path);
	return r;
}

static KVObject Line() => KVObject.Array([1, 1]);

static KVObject Attribute(string name, string text) {
	var value = KVObject.ListCollection();
	value.Add("eType", "PANEL_ATTRIBUTE_VALUE");
	value.Add("name", text);
	var attribute = KVObject.ListCollection();
	attribute.Add("eType", "PANEL_ATTRIBUTE");
	attribute.Add("name", name);
	attribute.Add("child", value);
	return attribute;
}

static KVObject Include(string path) {
	var reference = KVObject.ListCollection();
	reference.Add("eType", "REFERENCE_COMPILED");
	reference.Add("name", path);
	var include = KVObject.ListCollection();
	include.Add("eType", "INCLUDE");
	include.Add("child", reference);
	include.Add("sourceLineColumn", Line());
	return include;
}

// A node keeps one child under "child" and several under "vecChildren".
static void Put(KVObject children, string type, int at, KVObject item) {
	var all = Enumerable.Range(0, children.Count).Select(i => children[i]).ToList();
	int found = all.FindIndex(c => (string)c["eType"] == type);
	var items = new List<KVObject>();
	if (found >= 0) {
		if (all[found].ContainsKey("vecChildren")) items.AddRange(all[found]["vecChildren"].Values);
		else if (all[found].ContainsKey("child")) items.Add(all[found]["child"]);
	}
	items.Add(item);
	var node = KVObject.ListCollection();
	node.Add("eType", type);
	if (items.Count == 1) node.Add("child", items[0]);
	else node.Add("vecChildren", KVObject.Array(items));
	node.Add("sourceLineColumn", Line());
	if (found >= 0) all[found] = node;
	else all.Insert(Math.Min(at, all.Count), node);
	children.Clear();
	foreach (var c in all) children.Add(c);
}

static object? Plain(KVObject o) => o.IsArray ? o.Values.Select(Plain).ToArray() : o.IsCollection ? o.Children.ToDictionary(c => c.Key, c => Plain(c.Value)) : $"{o.ValueType}:{o.Flag}:{o}";
