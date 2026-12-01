function performance(events) {
  const shots = shotMetrics(events);
  const penalties = events.filter(e => e.kind === 'shot' && /(?:^|\b)rigore\s+(?:gol|sbagliato)\b/i.test(e.note || ''));
  const ownPenalties = penalties.filter(e => e.team === 'own');
  const againstPenalties = penalties.filter(e => e.team === 'against');
  const count = (kind, key, value) => events.filter(e => e.kind === kind && e[key] === value).length;
  return {
    ...shots, onTarget: shots.saves + shots.conceded, penalties: ownPenalties.length,
    penaltyGoals: ownPenalties.filter(isGoalEvent).length,
    penaltyConceded: againstPenalties.filter(isGoalEvent).length,
    penaltySaves: againstPenalties.filter(e => e.outcome === 'Parata').length,
    assists: count('assist', 'assistType', 'goal'),
    exclusions: count('exclusion', 'exclusionSide', 'against'),
    cfWon: count('counterfoul', 'counterfoulType', 'won'),
    cfLost: count('counterfoul', 'counterfoulType', 'suffered')
  };
}

const analysisScope = $('analysisScope');
const analysisSubject = $('analysisSubject');
const analysisMatches = $('analysisMatches');
const analysisMatchIds = new Set();
const percentage = (n, d) => d ? `${(100*n/d).toLocaleString('it-IT',{maximumFractionDigits:1})}%` : '—';
const metrics = [
  ['Gol','goals'],['Tiri','shots'],['Fuori','outside'],['Rigori segnati','penaltyGoals'],['Rigori tirati','penalties'],
  ['Assist','assists'],['Espulsioni subite','exclusions'],['Controfalli guadagnati','cfWon'],['Controfalli subiti','cfLost'],
  ['Parate','saves'],['Gol subiti','conceded'],['Tiri nello specchio ricevuti','onTarget'],['Parate su rigore','penaltySaves'],['Gol subiti su rigore','penaltyConceded']
];

function analysisSources() {
  const seen = new Set();
  return state.saved.filter(entry => {
    const snapshot = getSavedStatsSnapshot(entry);
    if (!snapshot || !Array.isArray(snapshot.events)) return false;
    const { date, time } = snapshot.match || {};
    const fingerprint = JSON.stringify([entry.seasonId, date, time, entry.opponent, snapshot.events.map(event => event.id)]);
    if (seen.has(fingerprint)) return false;
    seen.add(fingerprint);
    return true;
  });
}

function renderPerformance() {
  const sources = analysisSources();
  const scope = analysisScope.value;
  analysisMatches.replaceChildren();
  if (scope !== 'live') {
    if (scope === 'one' && !sources.some(entry => analysisMatchIds.has(entry.id)) && sources.length) analysisMatchIds.add(sources[0].id);
    const current = sources.find(entry => analysisMatchIds.has(entry.id));
    const list = document.createElement('fieldset');
    const legend = document.createElement('legend');
    legend.textContent = 'Scegli dall’archivio';
    list.append(legend);
    for (const entry of sources) {
      const label = document.createElement('label');
      const box = document.createElement('input');
      box.type = scope === 'one' ? 'radio' : 'checkbox';
      box.name = 'analysisMatch';
      box.checked = scope === 'one' ? entry === current : analysisMatchIds.has(entry.id);
      box.onchange = () => {
        if (scope === 'one') analysisMatchIds.clear();
        if (box.checked) analysisMatchIds.add(entry.id);
        else analysisMatchIds.delete(entry.id);
        renderPerformance();
      };
      label.append(box, ` ${fmtDate(entry.match?.date)} · ${entry.opponent || 'Avversaria'}`);
      list.append(label);
    }
    if (sources.length) analysisMatches.append(list);
  }
  const chosen = sources.filter(entry => analysisMatchIds.has(entry.id));
  const matches = scope === 'live' ? [{ snapshot:state, opponent:state.opponent.name, match:state.match }]
    : (scope === 'one' ? chosen.slice(0,1) : chosen).map(entry => ({...entry,snapshot:getSavedStatsSnapshot(entry)}));
  const roster = new Map();
  for (const {snapshot} of matches) {
    const involved = new Set([...(snapshot.selected || []), ...snapshot.events.map(e => e.athleteId)]);
    for (const a of snapshot.athletes || []) if (involved.has(a.id) && !roster.has(a.id)) roster.set(a.id,a);
  }
  const selectedId = analysisSubject.value;
  analysisSubject.replaceChildren(new Option('Tutta la rosa',''), ...[...roster.values()].sort((a,b)=>Number(a.cap)-Number(b.cap))
    .map(a => new Option(`#${a.cap} · ${a.name}${poolIsKeeper(a)?' · Portiere':''}`,a.id)));
  analysisSubject.value = roster.has(selectedId) ? selectedId : '';
  const subject = roster.get(analysisSubject.value);
  if (!matches.length) {
    $('analysisResults').textContent = 'Seleziona almeno una partita salvata.';
    return;
  }
  const rows = matches.map(({snapshot,opponent,match}) => ({
    label: `${fmtDate(match?.date)} · ${opponent || 'Avversaria'}`,
    events: snapshot.events.filter(e => !subject || e.athleteId === subject.id)
  }));
  const events = rows.flatMap(row => row.events);
  const totals = performance(events);
  const display = poolIsKeeper(subject)
    ? metrics.filter(([,key]) => ['saves','conceded','onTarget','penaltySaves','penaltyConceded','cfWon','cfLost'].includes(key))
    : subject ? metrics.slice(0,9) : metrics;
  const chart = (title, items) => {
    const max = Math.max(1,...items.map(([,value]) => value));
    return `<section class="analysis-chart"><h3>${esc(title)}</h3>${items.map(([label,value]) =>
      `<div class="analysis-bar"><span>${esc(label)}</span><meter min="0" max="${max}" value="${value}" aria-label="${esc(label)}"></meter><b>${value}</b></div>`).join('')}</section>`;
  };
  const table = (labels, body) => `<div class="table-scroll"><table><thead><tr>${labels.map(label=>`<th scope="col">${esc(label)}</th>`).join('')}</tr></thead><tbody>${body.map(row=>`<tr>${row.map(cell=>`<td>${esc(cell)}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const cells = result => [...display.map(([,key]) => result[key]),percentage(result.goals,result.shots),percentage(result.penaltyGoals,result.penalties),percentage(result.saves,result.onTarget)];
  const headers = [...display.map(([label]) => label),'% tiro','% rigori','% parate'];
  const byGame = rows.map(row => [row.label,...cells(performance(row.events))]);
  const byPlayer = [...roster.values()].map(a => [`#${a.cap} ${a.name}`,...cells(performance(events.filter(e=>e.athleteId===a.id)))]);
  const gameMetric = poolIsKeeper(subject) ? ['Parate per partita','saves'] : ['Gol per partita','goals'];
  $('analysisResults').innerHTML = `<p>${matches.length} ${matches.length === 1 ? 'partita' : 'partite'} · Efficacia tiro <b>${percentage(totals.goals,totals.shots)}</b> · Rigori <b>${percentage(totals.penaltyGoals,totals.penalties)}</b> · Parate <b>${percentage(totals.saves,totals.onTarget)}</b></p>
    <div class="analysis-charts">${chart('Totali per indicatore',display.map(([label,key])=>[label,totals[key]]))}${chart(gameMetric[0],rows.map(row=>[row.label,performance(row.events)[gameMetric[1]]]))}</div>
    <h3>Dettaglio per partita</h3>${table(['Incontro',...headers],byGame)}
    ${subject ? '' : '<h3>Confronto della rosa</h3>'+table(['Atleta',...headers],byPlayer)}
    <p class="muted">Le percentuali usano i totali degli eventi selezionati. % parate = parate ÷ (parate + gol subiti). I rigori includono solo gli esiti registrati esplicitamente come rigore.</p>`;
}

analysisScope.onchange = renderPerformance;
analysisSubject.onchange = renderPerformance;
$('tabStats').addEventListener('click', renderPerformance);
