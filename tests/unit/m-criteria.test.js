import test from 'node:test';
import assert from 'node:assert/strict';
import { evalM, baseOptions } from './helpers.js';
import { evaluateMany } from '../../src/core/m/engine.js';

const T = (columns, rows) => ({ columns, rows });

const cases = [
  ['Text.BeforeDelimiter("abc", "-")', 'abc'],
  ['Text.AfterDelimiter("abc", "-")', ''],
  ['Text.BetweenDelimiters("abc", "[", "]")', ''],
  ['Text.BeforeDelimiter("a-b-c", "-", {0, RelativePosition.FromEnd})', 'a-b'],
  ['Text.AfterDelimiter("a-b-c", "-", {0, RelativePosition.FromEnd})', 'c'],
  ['Text.AfterDelimiter("a-b-c", "-", {1, RelativePosition.FromStart})', 'c'],
  ['Table.Group(#table({"K","V"}, {{"a",1},{"A",2},{"b",3}}), {"K"}, {{"S", each List.Sum([V])}}, GroupKind.Global, Comparer.OrdinalIgnoreCase)', T(['K', 'S'], [['a', 3], ['b', 3]])],
  ['Table.Group(#table({"K","V"}, {{"a",1},{"A",2},{"b",3}}), {"K"}, {{"S", each List.Sum([V])}}, null, Comparer.FromCulture("en-US", true))', T(['K', 'S'], [['a', 3], ['b', 3]])],
  ['Table.Group(#table({"K"}, {{1},{null},{null},{2},{null}}), "K", {{"N", each Table.RowCount(_)}}, GroupKind.Local, (x, y) => Number.From(y <> null))', T(['K', 'N'], [[1, 3], [2, 2]])],
  ['Table.Group(#table({"K"}, {{1},{null},{2}}), {"K"}, {{"N", each Table.RowCount(_)}}, GroupKind.Local, (x, y) => Number.From(y[K] <> null))', T(['K', 'N'], [[1, 2], [2, 1]])],
  ['Table.Distinct(#table({"A"}, {{"x"},{"X"},{"y"}}), {"A", Comparer.OrdinalIgnoreCase})', T(['A'], [['x'], ['y']])],
  ['Table.Distinct(#table({"A","B"}, {{"x",1},{"X",1},{"x",2}}), {{"A", Comparer.OrdinalIgnoreCase}, "B"})', T(['A', 'B'], [['x', 1], ['x', 2]])],
  ['Table.Sort(#table({"A"}, {{1},{3},{2}}), {each [A], Order.Descending})', T(['A'], [[3], [2], [1]])],
  ['Table.Sort(#table({"A"}, {{1},{3},{2}}), {{each [A], Order.Descending}})', T(['A'], [[3], [2], [1]])],
  ['Table.Sort(#table({"A"}, {{1},{3},{2}}), (x, y) => Value.Compare(y[A], x[A]))', T(['A'], [[3], [2], [1]])],
  ['Table.Max(#table({"A"}, {{1},{-3},{2}}), each Number.Abs([A]))', { A: -3 }],
  ['Table.Min(#table({"A"}, {{1},{-3},{2}}), each [A])', { A: -3 }],
  ['Table.RemoveFirstN(#table({"A"}, {{1},{2},{3}}), each [A] < 3)', T(['A'], [[3]])],
  ['Table.RemoveLastN(#table({"A"}, {{1},{2},{3}}), each [A] > 1)', T(['A'], [[1]])],
  ['Table.SplitColumn(#table({"A"}, {{"a-b"},{"c"}}), "A", Splitter.SplitTextByDelimiter("-"), {"X","Y"}, "none")', T(['X', 'Y'], [['a', 'b'], ['c', 'none']])],
  ['Table.Schema(Table.AddIndexColumn(#table({"A"}, {{1}}), "I", 0, 1, Int64.Type)){1}[TypeName]', 'Int64.Type'],
  ['List.RemoveFirstN({1,2,3}, each _ < 3)', [3]],
  ['List.RemoveLastN({1,2,3}, each _ > 1)', [1]],
  ['List.MaxN({1,-5,3}, 2, each Number.Abs(_))', [-5, 3]],
  ['List.MinN({1,2,3}, each _ < 3)', [1, 2]],
  ['List.Difference({"a","B"}, {"A"}, Comparer.OrdinalIgnoreCase)', ['B']],
  ['List.Intersect({{"a","b"},{"A"}}, Comparer.OrdinalIgnoreCase)', ['a']],
  ['List.RemoveMatchingItems({"a","b"}, {"A"}, Comparer.OrdinalIgnoreCase)', ['b']],
  ['List.Distinct({{"a|sb"},{"a","b"}})', [['a|sb'], ['a', 'b']]],
  ['List.Count(List.Distinct({[a=1,b=2],[b=2,a=1]}))', 1],
  ['[a=1][[a],[z]]?', { a: 1, z: null }],
  ['#table({"A"}, {{1}})[[A],[Z]]?', T(['A', 'Z'], [[1, null]])],
  ['Table.RowCount(Table.Join(#table({"A"}, {{"a"}}), "A", #table({"B"}, {{"A"}}), "B", JoinKind.Inner, null, Comparer.OrdinalIgnoreCase))', 1],
  ['Table.RowCount(Table.Join(#table({"A"}, {{"a"}}), "A", #table({"B"}, {{"A"}}), "B", JoinKind.Inner))', 0],
  ['Table.RowCount(Table.ExpandTableColumn(Table.NestedJoin(#table({"A","C"}, {{"a",1}}), {"A","C"}, #table({"B","D"}, {{"A",1}}), {"B","D"}, "N", JoinKind.Inner, Comparer.OrdinalIgnoreCase), "N", {"B"}))', 1],
  ['Table.Contains(#table({"A","B"}, {{1,2}}), [A=1,B=9], "A")', true],
  ['Table.Contains(#table({"A","B"}, {{1,2}}), [A=1,B=9], {"A"})', true],
  ['Table.Contains(#table({"A","B"}, {{1,2}}), [A=1,B=9])', false],
  ['Table.RemoveMatchingRows(#table({"A","B"}, {{1,2},{3,4},{1,5}}), {[A=1,B=9]}, "A")', T(['A', 'B'], [[3, 4]])],
  ['Table.PositionOf(#table({"A","B"}, {{1,2},{3,4},{1,5}}), [A=1], Occurrence.First)', 0],
  ['Table.PositionOf(#table({"A","B"}, {{1,2},{3,4},{1,5}}), [A=1], Occurrence.Last)', 2],
  ['Table.PositionOf(#table({"A","B"}, {{1,2},{3,4},{1,5}}), [A=1], Occurrence.All)', [0, 2]],
  ['Table.PositionOf(#table({"A","B"}, {{1,2},{3,4},{1,5}}), [A=9], Occurrence.All)', []],
  ['Table.PositionOf(#table({"A","B"}, {{1,2},{3,4},{1,5}}), [A=3,B=9], null, "A")', 1],
  ['Table.ToRows(Table.FromList({"a"}, null, {"X","Y"}))', [['a', null]]],
  ['List.Transform(Record.FieldValues(Table.FromList({"a"}, null, {"X","Y"}){0}), each _)', ['a', null]],
  ['try Date.Year(#table({"A"}, {{1}})) otherwise "caught"', 'caught'],
  ['try Value.Is(1, null) otherwise "caught"', 'caught'],
  ['try Record.RenameFields([a=1], {1,2}) otherwise "caught"', 'caught'],
  ['(try Number.ToText(1, #table({"A"}, {{1}})))[Error][Reason]', 'Expression.Error'],
  ['try Text.Repeat("a", -1) otherwise "caught"', 'caught'],
  ['try List.Split({1,2}, 0) otherwise "caught"', 'caught'],
  ['try List.Split({1,2}, -1) otherwise "caught"', 'caught'],
  ['try List.Alternate({1,2,3}, 0, 0) otherwise "caught"', 'caught'],
  ['try Splitter.SplitTextByRepeatedLengths(0)("ab") otherwise "caught"', 'caught'],
  ['try Number.Abs("a") otherwise "caught"', 'caught'],
  ['try Number.Sign("a") otherwise "caught"', 'caught'],
  ['try Number.Sqrt("a") otherwise "caught"', 'caught'],
  ['try Number.Power("a", 2) otherwise "caught"', 'caught'],
  ['try Number.Mod(5, "a") otherwise "caught"', 'caught'],
  ['try Number.IntegerDivide("a", 2) otherwise "caught"', 'caught'],
  ['try Number.RoundUp("a") otherwise "caught"', 'caught'],
  ['try Number.Factorial("a") otherwise "caught"', 'caught'],
  ['try Number.Sin(true) otherwise "caught"', 'caught'],
  ['try Number.IsEven("2") otherwise "caught"', 'caught'],
  ['try Number.BitwiseAnd("a", 1) otherwise "caught"', 'caught'],
  ['try Number.RandomBetween("a", 2) otherwise "caught"', 'caught'],
  ['Number.Factorial(null)', null],
  ['Number.Abs(null)', null],
  ['Number.RoundUp(1.21, 1)', 1.3],
  ['try DateTimeZone.ZoneHours("a") otherwise "caught"', 'caught'],
  ['try DateTimeZone.ZoneMinutes(1) otherwise "caught"', 'caught'],
  ['try Time.StartOfHour("a") otherwise "caught"', 'caught'],
  ['try Duration.TotalDays("a") otherwise "caught"', 'caught'],
  ['try Duration.Days(1) otherwise "caught"', 'caught'],
  ['try Duration.TotalSeconds(#date(2020,1,1)) otherwise "caught"', 'caught'],
  ['Duration.TotalHours(#duration(1,0,0,0))', 24],
  ['Duration.Days(null)', null]
];

for (const [expr, expected] of cases) test(`criteria: ${expr}`, () => assert.deepEqual(evalM(expr), expected));

const sectionText = 'section Section1; shared Clock = #table({"D"}, {{DateTime.LocalNow()}}); shared Uses = Date.Year(DateTime.Date(Clock{0}[D])); shared Report = #table({"N"}, {{Uses}}); shared Plain = #table({"N"}, {{1}});';
const cache = (name) => ({ columns: [name === 'Clock' ? 'D' : 'N'], rows: [[{ t: 'n', v: 1 }]] });

for (const names of [['Clock', 'Report', 'Plain'], ['Report', 'Clock', 'Plain']]) {
  test(`a batch keeps the clock mark on dependents, in the order ${names.join(', ')}`, async () => {
    const seen = {};
    const compareTo = new Map(['Clock', 'Report', 'Plain'].map((n) => [n, cache(n)]));
    for await (const r of evaluateMany({ ...baseOptions, sectionText, compareTo }, names)) seen[r.name] = r;
    assert.deepEqual(seen.Clock.compare, { disabled: 'time' });
    assert.deepEqual(seen.Report.compare, { disabled: 'time' });
    assert.equal(seen.Plain.compare.matches, true);
    assert.deepEqual(seen.Plain.flags, []);
  });
}

for (const name of ['Table.Join(#table({"A"}, {{"a"}}), "A", #table({"B"}, {{"a"}}), "B", null, null, (x, y) => true)', 'Table.NestedJoin(#table({"A"}, {{"a"}}), "A", #table({"B"}, {{"a"}}), "B", "N", null, (x, y) => true)']) {
  test(`criteria: ${name} refuses the comparer`, () => assert.equal(evalM(name).message, `${name.slice(0, name.indexOf('('))} does not support this comparer in joins.`));
}
