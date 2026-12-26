const $ = (id) => document.getElementById(id);
const dialog = document.querySelector('dialog'),
  form = $('edit'),
  filters = $('filters');
const field = (name) => form.elements.namedItem(name);
let stage = '',
  page = 1,
  current,
  options,
  revision = 0;
async function api(path = '', method = 'GET', input) {
  const res = await fetch('/api/' + path, {
    method,
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input),
  });
  const value = await res.json();
  if (!res.ok) throw new Error(value.error);
  return value;
}
function append(parent, tag, value) {
  const el = document.createElement(tag);
  el.textContent = value;
  parent.append(el);
  return el;
}
function showError(error) {
  $('summary').textContent = error.message;
}
async function load() {
  const request = ++revision;
  const params = new URLSearchParams(new FormData(filters));
  params.set('stage', stage);
  params.set('page', page);
  const data = await api('proposals?' + params);
  if (request !== revision) return;
  $('summary').textContent =
    data.total.toLocaleString('en-US') + ' proposals  ·  ' + data.followUp + ' need follow-up';
  $('stages').replaceChildren();
  for (const item of data.byStage) {
    const button = append($('stages'), 'button', item.stage);
    button.setAttribute('aria-pressed', String(stage === item.stage));
    append(button, 'strong', item.n);
    append(button, 'small', item.overdue + ' follow-up');
    button.onclick = () => {
      stage = stage === item.stage ? '' : item.stage;
      refresh();
    };
  }
  const table = document.querySelector('tbody');
  table.replaceChildren();
  for (const r of data.rows) {
    const tr = table.insertRow();
    tr.insertCell().textContent = '#' + r.id;
    append(tr.insertCell(), 'button', r.title).onclick = () => open(r.id).catch(showError);
    for (const value of [r.department, r.stage, r.due]) tr.insertCell().textContent = value;
    const action = tr.insertCell();
    if (r.overdue) append(action, 'span', 'Follow up').className = 'flag';
    else action.textContent = r.active ? 'On track' : 'Complete';
  }
  $('page').textContent = data.total
    ? 'Page ' + page + ' of ' + Math.ceil(data.total / 20)
    : 'No matching proposals';
  $('prev').disabled = page <= 1;
  $('next').disabled = page * 20 >= data.total;
}
function refresh() {
  page = 1;
  load().catch(showError);
}
function choices(control, items) {
  control.replaceChildren(...items.map((v) => new Option(v, v)));
}
async function open(id) {
  current = id ? await api('proposals/' + id) : null;
  form.reset();
  $('error').textContent = '';
  $('heading').textContent = id ? '#' + id + ' · ' + current.title : 'New proposal';
  $('context').textContent = id
    ? current.department + ' · ' + current.stage + ' · Due ' + current.due
    : 'New proposals start as drafts.';
  form.hidden = !!id && !current.next.length;
  for (const key of ['title', 'department', 'stage', 'note']) {
    const hide = ['title', 'department'].includes(key) ? !!id : !id;
    field(key).disabled = hide;
    field(key).parentElement.hidden = hide;
  }
  choices(field('stage'), current?.next || []);
  field('due').value = current?.due || new Date().toISOString().slice(0, 10);
  $('history').replaceChildren();
  if (id) {
    append($('history'), 'h3', 'Audit history');
    for (const event of current.history) {
      const line = append($('history'), 'p', '');
      append(line, 'b', event.stage + ' · ' + event.actor);
      append(line, 'br', '');
      append(line, 'span', event.note + ' · Due ' + event.due);
      append(line, 'br', '');
      append(line, 'small', event.changed);
    }
  }
  dialog.showModal();
}
form.onsubmit = async (e) => {
  e.preventDefault();
  $('save').disabled = true;
  try {
    const input = Object.fromEntries(new FormData(form));
    if (current) input.version = current.version;
    const saved = await api(
      'proposals' + (current ? '/' + current.id : ''),
      current ? 'PATCH' : 'POST',
      input,
    );
    dialog.close();
    reset();
    filters.elements.q.value = saved.id;
    refresh();
  } catch (e) {
    $('error').textContent = e.message;
  } finally {
    $('save').disabled = false;
  }
};
function reset() {
  stage = '';
  filters.reset();
  filters.elements.asOf.value = options.baseline;
}
$('close').onclick = () => dialog.close();
$('new').onclick = () => open().catch(showError);
$('clearFilters').onclick = () => {
  reset();
  refresh();
};
$('next').onclick = () => {
  page++;
  load().catch(showError);
};
$('prev').onclick = () => {
  page--;
  load().catch(showError);
};
filters.onsubmit = (e) => {
  e.preventDefault();
  refresh();
};
filters.elements.follow.onchange = refresh;
async function init() {
  options = await api('options');
  for (const name of options.departments) filters.elements.department.add(new Option(name, name));
  choices(field('department'), options.departments);
  reset();
  refresh();
}
init().catch(showError);
