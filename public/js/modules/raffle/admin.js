// Tombola, côté organisation : vente des tickets à la table, lots des partenaires, tirage en direct.
// Chargé seulement à l'ouverture de l'onglet Tombola.
import { store } from '../../store.js';
import { html, raw, toast, confirmBox, euros, plural } from '../../ui.js';
import { uid } from '../../engine.js';
import { raffleOf, priceFor, nextNumber, stats, drawFor, secureRandom, saleOf, winnerName, ticketsLabel, METHODS, ROLL_MS } from './logic.js';

const hhmm = (iso) => (iso ? new Date(iso).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : '');
let lastSale = null; // dernière vente de cet écran : les numéros à écrire sur les souches

export function panel(ctx) {
  const { t } = ctx;
  const r = raffleOf(t);
  const st = stats(r);
  const sponsors = (t.sponsors || []).filter((s) => s.name);
  const next = r.prizes.find((p) => p.winner == null);
  const last = lastSale?.tid === t.id ? r.sales.find((s) => s.id === lastSale.id) : null;
  const sales = r.sales.slice().reverse();
  const prizeRow = (p, i) => {
    const s = p.winner != null ? saleOf(r, +p.winner) : null;
    return html`<li class="rf-prize ${p.winner != null ? 'won' : ''}">
      <span class="rf-rank num">${i + 1}</span>
      <div class="rf-what"><b>${p.label || 'Lot sans nom'}</b>${p.sponsor ? html`<span class="small muted">offert par ${p.sponsor}</span>` : ''}</div>
      ${p.winner != null
        ? html`<div class="rf-who"><span class="rf-num num">n° ${p.winner}</span><span>${s?.name || '?'}${s?.phone ? html` · <a href="tel:${s.phone}">${s.phone}</a>` : ''}</span></div>
          <div class="row" style="gap:.3rem"><button class="btn ghost sm" data-act="rf-replay" data-id="${p.id}" title="Rejouer l’annonce sur le grand écran">Rejouer</button><button class="btn ghost sm" data-act="rf-absent" data-id="${p.id}" title="Le gagnant n’est pas là : on retire et on tire un autre numéro">Absent</button></div>`
        : html`<button class="btn sm ${p === next ? 'ball' : 'ghost'}" data-act="rf-draw" data-id="${p.id}" ${st.tickets ? '' : 'disabled'}>Tirer ce lot</button>`}
    </li>`;
  };
  return html`<div class="stack">
    <div><h2 style="margin:0">Tombola</h2><p class="hint" style="margin:.25rem 0 0">Vendez les tickets à la table de marque, puis tirez les lots en direct : le grand écran fait rouler les numéros et annonce le gagnant.</p></div>
    <div class="wizard">
      <div class="stack">
        <form class="card stack rf-sell" data-form="rf-sale" aria-labelledby="rf-sell-h">
          <div class="row between"><h3 id="rf-sell-h" style="margin:0">Vendre des tickets</h3><span class="small muted">Prochain numéro : <b class="num">${nextNumber(r)}</b></span></div>
          <div class="grid3">
            <label class="f">Nom<input type="text" name="name" required maxlength="60" autocomplete="off" placeholder="Prénom et nom"></label>
            <label class="f">Téléphone<input type="tel" name="phone" maxlength="20" autocomplete="off" placeholder="Facultatif : joindre un gagnant parti"></label>
            <label class="f">Paiement<select name="method">${Object.entries(METHODS).map(([k, l]) => html`<option value="${k}">${l}</option>`)}</select></label>
          </div>
          <div class="rf-qty" role="group" aria-label="Nombre de tickets">
            ${[1, 2, 3, 5, 10].map((q) => html`<label class="rf-q"><input type="radio" name="qty" value="${q}" ${q === 1 ? raw('checked') : ''}><span><b class="num">${q}</b><small>${euros(priceFor(r, q))}</small></span></label>`)}
            <label class="f" style="margin:0;min-width:7rem">Autre<input type="number" name="other" min="1" max="200" inputmode="numeric" placeholder="Nombre"></label>
          </div>
          <div class="row between"><span class="hint">${r.bundle ? `${euros(r.price)} le ticket, ${r.bundle.qty} pour ${euros(r.bundle.price)}` : `${euros(r.price)} le ticket`}</span><button class="btn">Enregistrer la vente</button></div>
          ${last ? html`<div class="rf-last" role="status"><span>${last.name} :</span><b class="num">${ticketsLabel(last)}</b><span class="muted">${euros(last.amount)} · ${METHODS[last.method] || ''}</span><span class="small muted">Notez ces numéros sur les souches.</span></div>` : ''}
        </form>

        <section class="card stack" aria-labelledby="rf-draw-h">
          <div class="row between"><h3 id="rf-draw-h" style="margin:0">Tirage${r.prizes.length ? html` <span class="small muted">${r.prizes.filter((p) => p.winner != null).length}/${r.prizes.length} lots tirés</span>` : ''}</h3>
            ${next && st.tickets ? html`<button class="btn ball" data-act="rf-draw" data-id="${next.id}">Tirer le lot suivant</button>` : ''}</div>
          ${r.prizes.length ? html`<ol class="rf-prizes">${r.prizes.map(prizeRow)}</ol>` : html`<p class="hint" style="margin:0">Ajoutez les lots dans la colonne de droite : ils s’affichent sur le grand écran et dans le portail.</p>`}
          ${r.prizes.length && !st.tickets ? html`<p class="hint" style="margin:0">Le tirage s’ouvre dès le premier ticket vendu.</p>` : ''}
          <p class="hint" style="margin:0">Chaque tirage choisit au hasard parmi les tickets vendus qui n’ont encore rien gagné. Ouvrez le grand écran pendant le tirage : le numéro y roule quelques secondes avant d’afficher le gagnant.</p>
        </section>

        <section class="card stack" aria-labelledby="rf-sales-h">
          <h3 id="rf-sales-h" style="margin:0">Ventes (${st.buyers})</h3>
          ${sales.length ? html`<div style="overflow:auto"><table class="t"><thead><tr><th>Tickets</th><th>Nom</th><th>Téléphone</th><th class="n">Montant</th><th>Heure</th><th></th></tr></thead><tbody>
            ${sales.map((s) => html`<tr class="${s.cancelled ? 'muted' : ''}"><td class="num">${ticketsLabel(s)}</td><td>${s.cancelled ? html`<s>${s.name}</s>` : s.name}</td><td>${s.phone || ''}</td><td class="n num">${s.cancelled ? 'annulée' : html`${euros(s.amount)} <span class="small muted">${METHODS[s.method] || ''}</span>`}</td><td class="small muted">${hhmm(s.at)}</td>
              <td>${s.cancelled ? '' : html`<button class="btn ghost sm" data-act="rf-cancel" data-id="${s.id}">Annuler</button>`}</td></tr>`)}
          </tbody></table></div>` : html`<p class="hint" style="margin:0">Aucune vente pour l’instant.</p>`}
        </section>
      </div>
      <aside class="stack">
        <div class="card stack"><h3 style="margin:0">Bilan</h3>
          <div class="rf-kpi"><div><b class="num">${st.tickets}</b><span>${st.tickets > 1 ? 'tickets vendus' : 'ticket vendu'}</span></div><div><b class="num">${euros(st.revenue)}</b><span>encaissés</span></div></div>
          ${Object.keys(st.by).length ? html`<p class="small" style="margin:0">${Object.entries(st.by).map(([k, v]) => `${METHODS[k] || k} : ${euros(v)}`).join(' · ')}</p>` : ''}
        </div>
        <form class="card stack" data-nosubmit><h3 style="margin:0">Prix</h3>
          <div class="grid2">
            <label class="f">Le ticket (€)<input type="number" min="0.5" step="0.5" data-type="num" data-path="fun.raffle.price" value="${r.price}"></label>
            <label class="f">Tickets par lot<input type="number" min="0" max="50" data-type="num" data-path="fun.raffle.bundle.qty" value="${r.bundle?.qty || ''}" placeholder="ex. 5"></label>
          </div>
          <label class="f">Prix du lot (€)<input type="number" min="0" step="0.5" data-type="num" data-path="fun.raffle.bundle.price" value="${r.bundle?.price || ''}" placeholder="ex. 8"></label>
          <label class="check"><input type="checkbox" data-path="fun.raffle.open" ${r.open ? 'checked' : ''}> Ventes ouvertes (annoncées sur le grand écran)</label>
        </form>
        <div class="card stack"><h3 style="margin:0">Lots</h3>
          <p class="hint" style="margin:0">Dans l’ordre du tirage : en général du plus petit au plus beau.</p>
          ${sponsors.length ? html`<datalist id="rf-sponsors">${sponsors.map((s) => html`<option value="${s.name}">`)}</datalist>` : ''}
          ${r.prizes.map((p, i) => html`<div class="card flat stack" style="gap:.4rem">
            <div class="row between"><b class="small">Lot ${i + 1}${p.winner != null ? html` · <span class="muted">tiré (n° ${p.winner})</span>` : ''}</b>
              <span class="row" style="gap:.2rem">${i ? html`<button class="btn ghost sm" data-act="rf-up" data-id="${p.id}" aria-label="Monter le lot ${i + 1}">↑</button>` : ''}<button class="btn ghost sm" data-act="rf-rm" data-id="${p.id}" aria-label="Supprimer le lot ${i + 1}">Supprimer</button></span></div>
            <input type="text" data-path="fun.raffle.prizes.${i}.label" value="${p.label || ''}" maxlength="80" placeholder="Ex. : un maillot dédicacé" aria-label="Lot ${i + 1}">
            <input type="text" data-path="fun.raffle.prizes.${i}.sponsor" value="${p.sponsor || ''}" maxlength="60" list="rf-sponsors" placeholder="Offert par (facultatif)" aria-label="Partenaire du lot ${i + 1}">
          </div>`)}
          <div><button class="btn ghost sm" data-act="rf-add">Ajouter un lot</button></div>
          ${sponsors.length ? '' : html`<p class="small muted" style="margin:0">Les partenaires et leurs logos se règlent dans l’onglet Promotion : leur logo s’affiche alors avec leur lot.</p>`}
        </div>
        ${r.sales.length || r.prizes.some((p) => p.winner != null) ? html`<div class="card stack"><h3 style="margin:0">Remise à zéro</h3>
          <button class="btn ghost sm" data-act="rf-undo-draws" ${r.prizes.some((p) => p.winner != null) ? '' : 'disabled'}>Annuler tous les tirages</button>
          <button class="btn danger sm" data-act="rf-reset">Effacer ventes et tirages</button></div>` : ''}
      </aside>
    </div>
  </div>`;
}

const mutate = (t, fn) => store.mutate(t.id, (d) => { d.fun ??= {}; d.fun.raffle ??= {}; const x = d.fun.raffle; x.prizes ??= []; x.sales ??= []; fn(x, d); });

/** Formulaire de vente (data-form="rf-sale"). */
export async function onSubmit(ctx, e) {
  const fm = e.target;
  const name = fm.name.value.trim().replace(/\s+/g, ' ');
  const q = +fm.other.value || +(fm.querySelector('input[name=qty]:checked')?.value) || 1;
  if (!name) return;
  if (!(q >= 1 && q <= 200)) return toast('Entre 1 et 200 tickets par vente', 'err');
  const btn = fm.querySelector('button'); btn.disabled = true;
  try {
    let sale;
    await mutate(ctx.t, (x) => {
      const r = raffleOf({ fun: { raffle: x } });
      const from = nextNumber(r);
      sale = { id: uid(6), from, to: from + q - 1, name: name.slice(0, 60), phone: fm.phone.value.trim().slice(0, 20), method: fm.method.value in METHODS ? fm.method.value : 'cash', amount: fm.method.value === 'free' ? 0 : priceFor(r, q), at: new Date().toISOString() };
      x.sales.push(sale);
    });
    lastSale = { tid: ctx.t.id, id: sale.id };
    toast(`${name} : ${ticketsLabel(sale)}`, 'ok');
    ctx.rerender();
    setTimeout(() => document.querySelector('form[data-form=rf-sale] input[name=name]')?.focus(), 50);
  } catch (err) { toast(err.message, 'err'); btn.disabled = false; }
}

/** Actions de l'onglet (data-act="rf-…"). Renvoie true si l'action a été traitée. */
export async function onAction(ctx, act, b) {
  const { t } = ctx;
  const id = b.dataset.id;
  try {
    if (act === 'rf-add') await mutate(t, (x) => { x.prizes.push({ id: uid(5), label: '', sponsor: '', winner: null }); });
    else if (act === 'rf-rm') {
      const p = raffleOf(t).prizes.find((x) => x.id === id);
      if (p?.winner != null && !(await confirmBox('Supprimer ce lot ?', `Il a déjà été gagné par le n° ${p.winner}.`, 'Supprimer'))) return true;
      await mutate(t, (x) => { x.prizes = x.prizes.filter((p) => p.id !== id); });
    } else if (act === 'rf-up') await mutate(t, (x) => { const i = x.prizes.findIndex((p) => p.id === id); if (i > 0) [x.prizes[i - 1], x.prizes[i]] = [x.prizes[i], x.prizes[i - 1]]; });
    else if (act === 'rf-draw' || act === 'rf-absent') {
      const r = raffleOf(t);
      const p = r.prizes.find((x) => x.id === id);
      if (act === 'rf-absent' && !(await confirmBox(`Le n° ${p.winner} est absent ?`, 'Ce numéro ne pourra plus gagner ce lot ; un autre numéro est tiré tout de suite.', 'Tirer un autre numéro'))) return true;
      b.disabled = true;
      let won;
      await mutate(t, (x) => {
        const q = x.prizes.find((y) => y.id === id);
        if (!q) throw new Error('Lot introuvable');
        if (act === 'rf-absent' && q.winner != null) { q.skipped = [...(q.skipped || []), q.winner]; q.winner = null; }
        if (q.winner != null) { won = q.winner; return; } // déjà tiré sur un autre appareil
        won = q.winner = drawFor(raffleOf({ fun: { raffle: x } }), id, secureRandom);
        q.at = new Date().toISOString();
        x.live = { prizeId: id, at: q.at };
      });
      toast(`${p.label || 'Lot'} : n° ${won}`, 'ok');
      setTimeout(() => ctx.rerender(), ROLL_MS);
    } else if (act === 'rf-replay') await mutate(t, (x) => { x.live = { prizeId: id, at: new Date().toISOString() }; });
    else if (act === 'rf-cancel') {
      const s = raffleOf(t).sales.find((x) => x.id === id);
      const won = raffleOf(t).prizes.filter((p) => p.winner != null && +p.winner >= +s.from && +p.winner <= +s.to);
      if (!(await confirmBox(`Annuler la vente de ${s.name} ?`, `${ticketsLabel(s)}, ${euros(s.amount)} à rendre. Ces numéros ne seront plus tirés.${won.length ? ` Attention : ${plural(won.length, 'lot déjà gagné', 'lots déjà gagnés')} par ces numéros.` : ''}`, 'Annuler la vente'))) return true;
      await mutate(t, (x) => { const y = x.sales.find((z) => z.id === id); if (y) y.cancelled = true; });
    } else if (act === 'rf-undo-draws') {
      if (!(await confirmBox('Annuler tous les tirages ?', 'Les lots redeviennent à gagner. Les ventes sont gardées.', 'Annuler les tirages'))) return true;
      await mutate(t, (x) => { for (const p of x.prizes) { p.winner = null; delete p.at; delete p.skipped; } x.live = null; });
    } else if (act === 'rf-reset') {
      if (!(await confirmBox('Effacer ventes et tirages ?', 'La liste des acheteurs et les gagnants sont effacés. Les lots et le prix sont gardés.', 'Tout effacer'))) return true;
      await mutate(t, (x) => { x.sales = []; for (const p of x.prizes) { p.winner = null; delete p.at; delete p.skipped; } x.live = null; });
      lastSale = null;
    } else return false;
  } catch (e) { toast(e.message, 'err'); b.disabled = false; return true; }
  ctx.rerender();
  return true;
}
