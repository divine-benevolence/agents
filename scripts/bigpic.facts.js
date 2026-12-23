/* [computed value, words in _data/bigpic.yml that contain it] */
module.exports = W => { const c = W.calls, i = c.list.map(x => x.input); return [
  [i[0], 'Together that is 52 tokens'], [i.slice(0, 4).join(', ') + ' and ' + i[4], 'Five calls read 52, 74, 111, 160 and 165 tokens'], [c.read, '562 in total'], [c.wrote, 'to write 85'],
  [W.right, 'should be 18.42'], [W.wrong, 'and is 19.2'], [W.net[0], '12.75 becomes 13'], [W.net[1].toFixed(2), '2.60 becomes 3'],
  [W.alone, 'the jobs would take 16 minutes'], [W.path, 'at the same time 9'], [Math.round(100 * W.chain(.8, 8)), 'only in 17 of 100 cases'], [W.runs.length === 10 && W.runs.filter(Boolean).length === 8 ? 'eight' : '?', 'eight tries succeed']]; };
