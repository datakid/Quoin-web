using Microsoft.AnalysisServices.Tabular;

const string Suffix = " + 0";

if (args[0] == "make")
{
    var options = new SerializeOptions { SplitMultilineStrings = args[2] == "split" };
    File.WriteAllText(args[1], JsonSerializer.SerializeDatabase(Build(), options));
    return 0;
}

var original = JsonSerializer.DeserializeDatabase(File.ReadAllText(args[1]));
var edited = JsonSerializer.DeserializeDatabase(File.ReadAllText(args[2]));
var before = Expressions(original);
var after = Expressions(edited);
if (before.Count != 5 || after.Count != before.Count)
{
    Console.WriteLine($"FAIL expected 5 expressions, found {before.Count} and {after.Count}");
    return 1;
}

var failed = 0;
for (var i = 0; i < before.Count; i++)
{
    var ok = after[i].Name == before[i].Name && after[i].Get() == before[i].Get() + Suffix;
    Console.WriteLine($"{(ok ? "PASS" : "FAIL")} {before[i].Name}");
    if (!ok) failed++;
    after[i].Set(before[i].Get());
}

var same = JsonSerializer.SerializeDatabase(edited) == JsonSerializer.SerializeDatabase(original);
Console.WriteLine($"{(same ? "PASS" : "FAIL")} nothing else changed");
return failed == 0 && same ? 0 : 1;

static Database Build()
{
    var database = new Database { Name = "Quoin", ID = "Quoin", CompatibilityLevel = 1600 };
    database.Model = new Model { DiscourageImplicitMeasures = true };

    var sales = new Table { Name = "Sales" };
    sales.Columns.Add(new DataColumn { Name = "Value", DataType = DataType.Double, SourceColumn = "Value" });
    sales.Columns.Add(new CalculatedColumn { Name = "Twice", Expression = "Sales[Value] * 2" });
    sales.Partitions.Add(new Partition { Name = "Sales", Source = new MPartitionSource { Expression = "let\n    Source = #table({\"Value\"}, {{1}})\nin\n    Source" } });
    sales.Measures.Add(new Measure { Name = "Total", Expression = "SUM(Sales[Value])" });
    sales.Measures.Add(new Measure { Name = "Count \"all\"", Expression = "VAR n = COUNTROWS(Sales)\nRETURN\n    n & \"é \\ ✓ }] \"" });
    database.Model.Tables.Add(sales);

    var calc = new Table { Name = "Calc" };
    calc.Partitions.Add(new Partition { Name = "Calc", Source = new CalculatedPartitionSource { Expression = "ROW(\"v\", 1)" } });
    database.Model.Tables.Add(calc);

    var time = new Table { Name = "Time", CalculationGroup = new CalculationGroup() };
    time.Columns.Add(new DataColumn { Name = "Name", DataType = DataType.String, SourceColumn = "Name" });
    time.Partitions.Add(new Partition { Name = "Time", Source = new CalculationGroupSource() });
    time.CalculationGroup.CalculationItems.Add(new CalculationItem { Name = "Current", Expression = "SELECTEDMEASURE()" });
    database.Model.Tables.Add(time);
    return database;
}

static List<(string Name, Func<string> Get, Action<string> Set)> Expressions(Database database)
{
    var found = new List<(string Name, Func<string> Get, Action<string> Set)>();
    foreach (var table in database.Model.Tables)
    {
        foreach (var measure in table.Measures)
            found.Add(($"measure {measure.Name}", () => measure.Expression, value => measure.Expression = value));
        foreach (var column in table.Columns.OfType<CalculatedColumn>())
            found.Add(($"column {column.Name}", () => column.Expression, value => column.Expression = value));
        foreach (var partition in table.Partitions)
            if (partition.Source is CalculatedPartitionSource source)
                found.Add(($"table {partition.Name}", () => source.Expression, value => source.Expression = value));
        if (table.CalculationGroup is null) continue;
        foreach (var item in table.CalculationGroup.CalculationItems)
            found.Add(($"item {item.Name}", () => item.Expression, value => item.Expression = value));
    }
    return found;
}
