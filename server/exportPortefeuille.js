// Export Excel detaille d'un portefeuille (GET /api/portefeuilles/:id/export).
// Deux feuilles : "Synthese" (totaux) et "Positions" (une ligne par valeur).
// Les montants derives sont de vraies formules Excel (l'utilisateur peut
// modifier une quantite ou un cours et voir les totaux suivre), assorties de
// leur resultat deja calcule pour les lecteurs qui n'evaluent pas les
// formules (apercu mobile, import). Memes definitions que le client
// (public/app.js : latenteEur, coursVeille, variationJourEur).

const ExcelJS = require('exceljs');

const FORMAT_EUR = '#,##0.00 "EUR";[Red]-#,##0.00 "EUR"';
const FORMAT_EUR_SIGNE = '+#,##0.00 "EUR";[Red]-#,##0.00 "EUR";0.00 "EUR"';
const FORMAT_PCT_SIGNE = '+0.00%;[Red]-0.00%;0.00%';
const FORMAT_PCT = '0.00%';

const COULEUR_ENTETE = 'FF1B2438';

// Cloture de la veille deduite de cours/variation (variation en %), meme
// derivation que coursVeille() cote client.
function coursVeille(cours, variationPct) {
  return variationPct ? cours / (1 + variationPct / 100) : cours;
}

function styleEntete(row) {
  row.font = { bold: true, color: { argb: 'FFFFFFFF' } };
  row.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
  row.eachCell((cell) => {
    cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: COULEUR_ENTETE } };
  });
}

async function construireClasseur({ portefeuille, positions, date = new Date() }) {
  const wb = new ExcelJS.Workbook();
  wb.creator = 'Portfolio Tracker';
  wb.created = date;

  const synthese = wb.addWorksheet('Synthese');
  const feuille = wb.addWorksheet('Positions', { views: [{ state: 'frozen', xSplit: 2, ySplit: 1 }] });

  feuille.columns = [
    { header: 'Ticker', key: 'ticker', width: 12 },
    { header: 'Nom', key: 'nom', width: 32 },
    { header: 'Type', key: 'type', width: 10 },
    { header: 'Quantite', key: 'quantite', width: 11 },
    { header: 'Prix de revient', key: 'prixRevient', width: 15 },
    { header: 'Cours', key: 'cours', width: 13 },
    { header: 'Variation du jour', key: 'variation', width: 12 },
    { header: 'Cout total', key: 'cout', width: 15 },
    { header: 'Valeur', key: 'valeur', width: 15 },
    { header: '+/- value', key: 'latente', width: 15 },
    { header: '+/- value (%)', key: 'latentePct', width: 12 },
    { header: 'Variation du jour (EUR)', key: 'jourEur', width: 16 },
    { header: 'Poids', key: 'poids', width: 9 },
    { header: 'Derniere MAJ du cours', key: 'maj', width: 20 }
  ];
  styleEntete(feuille.getRow(1));
  feuille.getRow(1).height = 32;

  const triees = [...positions].sort((a, b) => (a.ordre || 0) - (b.ordre || 0));
  const n = triees.length;
  const derniere = n + 1;
  const ligneTotal = n + 2;

  // Une seule passe : cout/valeur/veille de chaque position, puis totaux.
  const calculs = triees.map((p) => ({
    cout: p.prixRevient * p.quantite,
    valeur: p.cours * p.quantite,
    veille: coursVeille(p.cours, p.variation)
  }));
  const totalValeur = calculs.reduce((acc, c) => acc + c.valeur, 0);
  const totalCout = calculs.reduce((acc, c) => acc + c.cout, 0);
  const totalVeille = calculs.reduce((acc, c, i) => acc + c.veille * triees[i].quantite, 0);
  const totalJour = totalValeur - totalVeille;
  const latentePct = totalCout ? (totalValeur - totalCout) / totalCout : 0;

  triees.forEach((p, i) => {
    const r = i + 2;
    const { cout, valeur, veille } = calculs[i];
    feuille.addRow({
      ticker: p.ticker,
      nom: p.nom || p.ticker,
      type: p.type,
      quantite: p.quantite,
      prixRevient: p.prixRevient,
      cours: p.cours,
      variation: (p.variation || 0) / 100,
      cout: { formula: `D${r}*E${r}`, result: cout },
      valeur: { formula: `D${r}*F${r}`, result: valeur },
      latente: { formula: `I${r}-H${r}`, result: valeur - cout },
      latentePct: { formula: `IF(H${r}=0,0,J${r}/H${r})`, result: cout ? (valeur - cout) / cout : 0 },
      jourEur: { formula: `D${r}*(F${r}-F${r}/(1+G${r}))`, result: (p.cours - veille) * p.quantite },
      poids: { formula: `IF(I$${ligneTotal}=0,0,I${r}/I$${ligneTotal})`, result: totalValeur ? valeur / totalValeur : 0 },
      maj: p.derniereMaj ? new Date(p.derniereMaj) : null
    });
  });

  const total = feuille.getRow(ligneTotal);
  total.getCell('A').value = 'TOTAL';
  if (n > 0) {
    const somme = (col, result) => ({ formula: `SUM(${col}2:${col}${derniere})`, result });
    total.getCell('H').value = somme('H', totalCout);
    total.getCell('I').value = somme('I', totalValeur);
    total.getCell('J').value = { formula: `I${ligneTotal}-H${ligneTotal}`, result: totalValeur - totalCout };
    total.getCell('K').value = { formula: `IF(H${ligneTotal}=0,0,J${ligneTotal}/H${ligneTotal})`, result: latentePct };
    total.getCell('L').value = somme('L', totalJour);
    total.getCell('M').value = somme('M', totalValeur ? 1 : 0);
  }
  total.font = { bold: true };
  for (let c = 1; c <= 14; c += 1) {
    total.getCell(c).border = { top: { style: 'medium' } };
  }

  for (let r = 2; r <= ligneTotal; r += 1) {
    const row = feuille.getRow(r);
    row.getCell('D').numFmt = '#,##0.####';
    row.getCell('E').numFmt = FORMAT_EUR;
    row.getCell('F').numFmt = FORMAT_EUR;
    row.getCell('G').numFmt = FORMAT_PCT_SIGNE;
    row.getCell('H').numFmt = FORMAT_EUR;
    row.getCell('I').numFmt = FORMAT_EUR;
    row.getCell('J').numFmt = FORMAT_EUR_SIGNE;
    row.getCell('K').numFmt = FORMAT_PCT_SIGNE;
    row.getCell('L').numFmt = FORMAT_EUR_SIGNE;
    row.getCell('M').numFmt = FORMAT_PCT;
    row.getCell('N').numFmt = 'dd/mm/yyyy hh:mm';
  }
  feuille.autoFilter = { from: 'A1', to: `N${derniere}` };

  // Feuille de synthese : renvoie vers les totaux de la feuille Positions.
  synthese.columns = [
    { key: 'libelle', width: 32 },
    { key: 'valeur', width: 22 }
  ];
  synthese.mergeCells('A1:B1');
  synthese.getCell('A1').value = `Portefeuille : ${portefeuille.nom}`;
  synthese.getCell('A1').font = { bold: true, size: 14 };

  const ref = (col, result) => (n > 0 ? { formula: `Positions!${col}${ligneTotal}`, result } : 0);
  const veilleFormule = `(Positions!I${ligneTotal}-Positions!L${ligneTotal})`;
  const lignes = [
    ["Date de l'export", date, 'dd/mm/yyyy hh:mm'],
    ['Nombre de valeurs', n, '0'],
    ['Valeur totale', ref('I', totalValeur), FORMAT_EUR],
    ['Cout total (prix de revient)', ref('H', totalCout), FORMAT_EUR],
    ['Plus/moins-value latente', ref('J', totalValeur - totalCout), FORMAT_EUR_SIGNE],
    ['Plus/moins-value latente (%)', ref('K', latentePct), FORMAT_PCT_SIGNE],
    ['Variation du jour', ref('L', totalJour), FORMAT_EUR_SIGNE],
    [
      'Variation du jour (%)',
      n > 0
        ? {
            formula: `IF(${veilleFormule}=0,0,Positions!L${ligneTotal}/${veilleFormule})`,
            result: totalVeille ? totalJour / totalVeille : 0
          }
        : 0,
      FORMAT_PCT_SIGNE
    ]
  ];
  lignes.forEach(([libelle, valeur, fmt], i) => {
    const row = synthese.getRow(i + 3);
    row.getCell('A').value = libelle;
    row.getCell('A').font = { bold: true };
    row.getCell('B').value = valeur;
    row.getCell('B').numFmt = fmt;
    row.getCell('B').alignment = { horizontal: 'right' };
  });
  const note = synthese.getCell(`A${lignes.length + 4}`);
  note.value = 'Montants en EUR. Cours issus de Yahoo Finance a la derniere mise a jour (colonne "Derniere MAJ du cours").';
  note.font = { italic: true, color: { argb: 'FF5F6368' } };

  return wb;
}

// Nom de fichier ASCII sur : lettres/chiffres, le reste devient un tiret.
function nomFichier(nomPortefeuille, date = new Date()) {
  const slug =
    String(nomPortefeuille || '')
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .replace(/[^A-Za-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'portefeuille';
  return `portefeuille-${slug}-${date.toISOString().slice(0, 10)}.xlsx`;
}

module.exports = { construireClasseur, nomFichier };
