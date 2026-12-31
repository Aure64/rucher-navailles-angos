(function () {
  'use strict';

  /* ------------------------------------------------------------------
     Réglages
     ------------------------------------------------------------------ */

  var SITE = { nom: 'Navailles-Angos', lat: 43.4147, lon: -0.3411 };

  // Repères de récolte. Ce sont des choix raisonnables tirés de sources
  // apicoles, pas des valeurs officielles : ils sont affichés sur la page.
  var SEUILS = {
    humidite: { bon: 70, moyen: 80 },          // % d'humidité de l'air
    vent: { bon: 20, moyen: 30 },              // km/h
    temp: { bonMin: 18, bonMax: 30, moyenMin: 15, moyenMax: 33 }, // °C
    pluieHeure: 0.3,                           // mm dans l'heure
    pluieVeille: 1,                            // mm la veille
    creneauMin: 2,                             // heures favorables de suite
    heureDebut: 9,
    heureFin: 18
  };

  var NB_JOURS = 14;
  var DEMO_AUJOURDHUI = '2026-05-07';
  var DEMO_FIN = '2026-05-20';
  var DEMO_VEILLE = '2026-05-06';
  var CHAMPS = 'temperature_2m,relative_humidity_2m,precipitation,wind_speed_10m';
  var CLE_RECOLTES = 'rucher-navailles:recoltes';
  var CLE_HAUSSES = 'rucher-navailles:hausses';

  /* ------------------------------------------------------------------
     Dates (toujours en chaînes AAAA-MM-JJ, heure de Paris)
     ------------------------------------------------------------------ */

  function versDate(jour) { return new Date(jour + 'T12:00:00Z'); }

  function ecartJours(debut, fin) {
    return Math.round((versDate(fin) - versDate(debut)) / 86400000);
  }

  function mois(jour) { return Number(jour.slice(5, 7)); }
  function numero(jour) { return Number(jour.slice(8, 10)); }

  function formatDate(jour, options) {
    options.timeZone = 'UTC';
    return new Intl.DateTimeFormat('fr-FR', options).format(versDate(jour));
  }

  function dateLongue(jour) {
    return formatDate(jour, { weekday: 'long', day: 'numeric', month: 'long' });
  }

  function aujourdhuiParis() {
    var morceaux = new Intl.DateTimeFormat('en-CA', {
      timeZone: 'Europe/Paris', year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', hourCycle: 'h23'
    }).formatToParts(new Date());
    var v = {};
    morceaux.forEach(function (m) { v[m.type] = m.value; });
    return { jour: v.year + '-' + v.month + '-' + v.day, heure: Number(v.hour) };
  }

  function horsSaison(jour) {
    var m = mois(jour);
    return m >= 10 || m <= 3;
  }

  /* ------------------------------------------------------------------
     Calcul du verdict de récolte
     ------------------------------------------------------------------ */

  function niveauHumidite(v) { return v < SEUILS.humidite.bon ? 2 : v < SEUILS.humidite.moyen ? 1 : 0; }
  function niveauVent(v) { return v < SEUILS.vent.bon ? 2 : v < SEUILS.vent.moyen ? 1 : 0; }
  function niveauTemp(v) {
    var t = SEUILS.temp;
    if (v >= t.bonMin && v <= t.bonMax) return 2;
    if (v >= t.moyenMin && v <= t.moyenMax) return 1;
    return 0;
  }
  function niveauHeure(h) {
    var pluie = h.p === 0 ? 2 : h.p < SEUILS.pluieHeure ? 1 : 0;
    return Math.min(pluie, niveauHumidite(h.rh), niveauVent(h.w), niveauTemp(h.t));
  }

  function somme(liste, champ) {
    return liste.reduce(function (total, h) { return total + h[champ]; }, 0);
  }
  function moyenne(liste, champ) { return liste.length ? somme(liste, champ) / liste.length : 0; }

  // Première suite d'au moins `creneauMin` heures dont le niveau atteint `mini`.
  function trouverCreneau(heures, mini, depuis) {
    var debut = null;
    for (var h = Math.max(SEUILS.heureDebut, depuis); h <= SEUILS.heureFin; h++) {
      var ok = h < SEUILS.heureFin && heures[h] && niveauHeure(heures[h]) >= mini;
      if (ok && debut === null) debut = h;
      if (!ok && debut !== null) {
        if (h - debut >= SEUILS.creneauMin) return { debut: debut, fin: h, niveau: mini };
        debut = null;
      }
    }
    return null;
  }

  function evaluerJour(jour, heures, heuresVeille, depuis) {
    depuis = depuis || 0;
    var creneau = trouverCreneau(heures, 2, depuis) || trouverCreneau(heures, 1, depuis);
    var plage = heures.filter(function (h, i) {
      return creneau ? i >= creneau.debut && i < creneau.fin : i >= SEUILS.heureDebut && i < SEUILS.heureFin;
    });

    var pluiePlage = somme(plage, 'p');
    var pluieVeille = heuresVeille ? somme(heuresVeille, 'p') : 0;
    var pluieAvant = somme(heures.slice(0, creneau ? creneau.debut : SEUILS.heureDebut), 'p');
    var niveauPluie = pluiePlage >= 1 ? 0
      : (pluiePlage > 0 || pluieVeille >= SEUILS.pluieVeille || pluieAvant >= SEUILS.pluieHeure) ? 1 : 2;

    var humidite = moyenne(plage, 'rh');
    var vent = Math.max.apply(null, plage.map(function (h) { return h.w; }));
    var temp = moyenne(plage, 't');

    var criteres = {
      pluie: { niveau: niveauPluie, plage: pluiePlage, veille: pluieVeille, avant: pluieAvant },
      humidite: { niveau: niveauHumidite(humidite), valeur: Math.round(humidite) },
      vent: { niveau: niveauVent(vent), valeur: Math.round(vent) },
      temp: { niveau: niveauTemp(temp), valeur: Math.round(temp), chaud: temp > SEUILS.temp.bonMax }
    };

    var meteo = !creneau ? 'bad' : (creneau.niveau === 2 && niveauPluie === 2) ? 'good' : 'mid';
    var tropTard = !creneau && depuis >= SEUILS.heureFin - SEUILS.creneauMin;

    return {
      jour: jour,
      verdict: horsSaison(jour) ? 'off' : meteo,
      meteo: meteo,
      creneau: creneau,
      tropTard: tropTard,
      criteres: criteres,
      tmax: Math.round(Math.max.apply(null, heures.map(function (h) { return h.t; }))),
      pluieJour: somme(heures, 'p')
    };
  }

  function construireJours(horaire, premierJour, heureActuelle) {
    var parJour = {};
    horaire.time.forEach(function (instant, i) {
      var jour = instant.slice(0, 10);
      var valeurs = {
        t: horaire.temperature_2m[i],
        rh: horaire.relative_humidity_2m[i],
        p: horaire.precipitation[i],
        w: horaire.wind_speed_10m[i]
      };
      if (valeurs.t === null || valeurs.rh === null || valeurs.p === null || valeurs.w === null) return;
      (parJour[jour] = parJour[jour] || []).push(valeurs);
    });

    var dates = Object.keys(parJour).sort();
    var jours = [];
    dates.forEach(function (jour, i) {
      if (jour < premierJour || jours.length >= NB_JOURS || parJour[jour].length < 24) return;
      var depuis = jour === premierJour ? heureActuelle : 0;
      jours.push(evaluerJour(jour, parJour[jour], i > 0 ? parJour[dates[i - 1]] : null, depuis));
    });
    return jours;
  }

  /* ------------------------------------------------------------------
     Textes du verdict
     ------------------------------------------------------------------ */

  var VERDICTS = {
    good: { titre: 'Bon jour pour récolter', court: 'Bon' },
    mid: { titre: 'Jour moyen', court: 'Moyen' },
    bad: { titre: 'Pas de récolte', court: 'Non' },
    off: { titre: 'Hors saison', court: 'Repos' }
  };
  var ETATS = ['Non', 'Limite', 'Bon'];

  function mm(v) { return (Math.round(v * 10) / 10).toString().replace('.', ',') + ' mm'; }

  function phrasesCriteres(c) {
    var pluie;
    if (c.pluie.niveau === 0) pluie = 'Pluie prévue (' + mm(c.pluie.plage) + ').';
    else if (c.pluie.plage > 0) pluie = 'Quelques gouttes possibles (' + mm(c.pluie.plage) + ').';
    else if (c.pluie.avant >= SEUILS.pluieHeure) pluie = 'Pluie plus tôt dans la journée (' + mm(c.pluie.avant) + ').';
    else if (c.pluie.veille >= SEUILS.pluieVeille) pluie = 'Sec, mais il a plu la veille (' + mm(c.pluie.veille) + ').';
    else pluie = 'Pas de pluie, et la veille était sèche.';

    var h = c.humidite.valeur + ' %';
    var humidite = c.humidite.niveau === 2 ? 'Air sec (' + h + ') : le miel ne reprend pas d\u2019eau.'
      : c.humidite.niveau === 1 ? 'Air un peu humide (' + h + ').'
      : 'Air trop humide (' + h + ') : le miel absorberait l\u2019eau.';

    var v = c.vent.valeur + ' km/h';
    var vent = c.vent.niveau === 2 ? 'Vent faible (' + v + ').'
      : c.vent.niveau === 1 ? 'Vent sensible (' + v + ').'
      : 'Vent fort (' + v + ') : abeilles nerveuses.';

    var t = c.temp.valeur + ' °C';
    var temp = c.temp.niveau === 2 ? t + ' : les butineuses sont dehors.'
      : c.temp.chaud ? t + (c.temp.niveau === 1 ? ' : il fait chaud.' : ' : trop chaud pour ouvrir.')
      : c.temp.niveau === 1 ? t + ' : un peu frais.'
      : t + ' : trop froid pour ouvrir les ruches.';

    return [
      { cle: 'pluie', nom: 'Pluie', niveau: c.pluie.niveau, phrase: pluie },
      { cle: 'humidite', nom: 'Humidité de l\u2019air', niveau: c.humidite.niveau, phrase: humidite },
      { cle: 'vent', nom: 'Vent', niveau: c.vent.niveau, phrase: vent },
      { cle: 'temp', nom: 'Température', niveau: c.temp.niveau, phrase: temp }
    ];
  }

  function raison(j) {
    var noms = { pluie: 'la pluie', humidite: 'l\u2019humidité de l\u2019air', vent: 'le vent', temp: 'la température' };
    function liste(niveau) {
      return Object.keys(noms).filter(function (c) { return j.criteres[c].niveau === niveau; })
        .map(function (c) { return noms[c]; }).join(', ');
    }
    if (j.verdict === 'off') return 'Pas de récolte entre octobre et mars. La météo reste affichée pour vos visites au rucher.';
    if (j.verdict === 'good') return 'Temps sec, air sec, peu de vent : les conditions sont réunies.';
    if (j.tropTard) return 'Il est trop tard pour récolter aujourd\u2019hui.';
    if (j.verdict === 'mid') return liste(1) ? 'À surveiller : ' + liste(1) + '.' : 'Conditions correctes, sans plus.';
    return liste(0) ? 'Ce qui bloque : ' + liste(0) + '.'
      : 'Pas deux heures favorables de suite entre ' + SEUILS.heureDebut + ' h et ' + SEUILS.heureFin + ' h.';
  }

  /* ------------------------------------------------------------------
     Conseil de nourrissement
     ------------------------------------------------------------------ */

  function conseilNourrissement(jour, hausses, joursDepuisRecolte, jours) {
    var m = mois(jour);
    var d = numero(jour);
    var prochains = (jours || []).slice(0, 5);
    var douceur = prochains.length ? Math.round(moyenne(prochains, 'tmax')) : null;

    if (hausses) {
      return { etat: 'non', titre: 'Ne pas nourrir',
        texte: 'Les hausses sont posées : le sirop finirait dans le miel. Seule exception, une colonie en famine avérée, avec un apport au plus juste.' };
    }
    if (m >= 11 || m <= 2) {
      return { etat: 'veille', titre: 'Candi si la ruche est légère',
        texte: 'Il fait trop froid pour le sirop : sous 13 °C, les abeilles restent en grappe. Soupesez les ruches et posez un pain de candi sur celles qui manquent de réserves.' };
    }
    if (m === 3 || m === 4) {
      if (douceur !== null && douceur >= 16) {
        return { etat: 'oui', titre: 'Sirop léger possible',
          texte: 'La douceur est là (' + douceur + ' °C en journée). Un sirop léger 50/50 en petites doses relance la ponte. Arrêtez dès la pose des hausses.' };
      }
      return { etat: 'veille', titre: 'Candi plutôt que sirop',
        texte: 'Les journées restent fraîches' + (douceur !== null ? ' (' + douceur + ' °C)' : '') + '. Gardez le candi pour les ruches légères et attendez 16 °C pour le sirop.' };
    }
    if (m === 10 && d > 10) {
      return { etat: 'veille', titre: 'Trop tard pour le sirop',
        texte: 'Passé début octobre, les abeilles n\u2019ont plus le temps de stocker le sirop avant le froid. Si les réserves manquent, prévoyez du candi.' };
    }
    if ((m === 8 && d >= 15) || m === 9 || m === 10) {
      var debut = joursDepuisRecolte !== null && joursDepuisRecolte <= 21
        ? 'Récolte faite il y a ' + joursDepuisRecolte + (joursDepuisRecolte > 1 ? ' jours' : ' jour') + ' : commencez par un sirop léger 50/50, environ 500 g tous les 2 à 3 jours, pour relancer la ponte.'
        : 'Après la dernière récolte, un sirop léger 50/50 en petites doses relance la ponte.';
      return { etat: 'oui', titre: 'C\u2019est le moment de nourrir',
        texte: debut + ' Passez ensuite au sirop lourd pour les réserves d\u2019hiver, à terminer avant début octobre.' };
    }
    var bloques = 0;
    while (bloques < (jours || []).length && jours[bloques].meteo === 'bad') bloques++;
    if (bloques >= 5) {
      return { etat: 'veille', titre: 'Surveiller les réserves',
        texte: bloques + ' jours de suite sans sortie possible pour les abeilles : risque de disette. Soupesez les ruches avant de décider.' };
    }
    return { etat: 'non', titre: 'Pas besoin de nourrir',
      texte: 'En pleine saison, les abeilles trouvent ce qu\u2019il leur faut. Ne nourrissez qu\u2019en cas de disette, et jamais avec les hausses posées.' };
  }

  /* ------------------------------------------------------------------
     Frelons asiatiques
     ------------------------------------------------------------------ */

  function conseilFrelons(jour, jours) {
    var m = mois(jour);
    var d = numero(jour);
    var prochains = (jours || []).slice(0, 5);
    var douceur = prochains.length ? Math.round(moyenne(prochains, 'tmax')) : null;

    if ((m === 2 && d >= 15) || m === 3 || m === 4 || (m === 5 && d <= 15)) {
      if (douceur !== null && douceur < 13) {
        return { etat: 'veille', titre: 'Préparer les pièges',
          texte: 'Les reines fondatrices sortent d\u2019hivernage aux premiers jours doux. Il fait encore frais (' + douceur + ' °C) : préparez des pièges sélectifs, à poser près du rucher dès que les journées passent 13 °C.' };
      }
      return { etat: 'oui', titre: 'Piéger les fondatrices',
        texte: 'Les reines fondatrices cherchent où bâtir leur nid' + (douceur !== null ? ' (' + douceur + ' °C en journée)' : '') + '. Posez des pièges sélectifs près du rucher et relevez-les souvent : chaque reine prise est un nid en moins, dans un rayon d\u2019environ 200 m.' };
    }
    if (m === 5 || m === 6) {
      return { etat: 'veille', titre: 'Repérer les nids',
        texte: 'Les premiers nids sont petits et bas (abris, haies, avant-toits). Retirez les pièges de printemps et signalez tout nid à la mairie pour le faire détruire.' };
    }
    if (m === 7) {
      return { etat: 'oui', titre: 'Protéger les entrées',
        texte: 'Les premiers frelons arrivent devant les ruches. Posez dès maintenant réducteurs d\u2019entrée ou muselières, et la harpe électrique si vous en avez une : elle est plus efficace installée tôt.' };
    }
    if (m >= 8 && m <= 10) {
      return { etat: 'oui', titre: 'Pression forte',
        texte: 'C\u2019est le pic de prédation : les frelons en vol stationnaire bloquent les butineuses. Gardez muselières et réducteurs en place, surveillez les réserves des ruches affaiblies, et ne piégez que si le rucher est très attaqué.' };
    }
    if (m === 11) {
      return { etat: 'veille', titre: 'Fin de saison des frelons',
        texte: 'La pression retombe avec le froid. Laissez les protections tant que vous voyez des frelons devant les ruches.' };
    }
    return { etat: 'non', titre: 'Période calme',
      texte: 'Les colonies de frelons meurent avec l\u2019hiver et les nids restent vides. Rien à faire au rucher, sinon préparer les pièges pour février.' };
  }

  var logique = {
    conseilFrelons: conseilFrelons,
    SEUILS: SEUILS, evaluerJour: evaluerJour, construireJours: construireJours,
    conseilNourrissement: conseilNourrissement, raison: raison, phrasesCriteres: phrasesCriteres,
    ecartJours: ecartJours, horsSaison: horsSaison
  };
  if (typeof module !== 'undefined' && module.exports) module.exports = logique;
  if (typeof document === 'undefined') return;

  /* ------------------------------------------------------------------
     Interface
     ------------------------------------------------------------------ */

  var ICONES = [
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M6 6l12 12M18 6L6 18"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M5 12h14"/></svg>',
    '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M4.5 12.5l5 5L19.5 7"/></svg>'
  ];

  function el(id) { return document.getElementById(id); }

  var etat = {
    mode: 'live',
    aujourdhui: aujourdhuiParis().jour,
    jours: [],
    choisi: 0,
    chargement: false,
    recoltesDemo: [{ id: 'demo', date: '2026-04-22', note: 'Miel de printemps (exemple)' }],
    supprimee: null,
    requete: 0
  };

  /* --- Stockage ---------------------------------------------------- */

  function lireRecoltes() {
    if (etat.mode === 'demo') return etat.recoltesDemo;
    try {
      var brut = JSON.parse(localStorage.getItem(CLE_RECOLTES) || '[]');
      return Array.isArray(brut) ? brut.filter(function (r) { return r && /^\d{4}-\d{2}-\d{2}$/.test(r.date); }) : [];
    } catch (e) { return []; }
  }

  function ecrireRecoltes(liste) {
    liste.sort(function (a, b) { return a.date < b.date ? 1 : -1; });
    if (etat.mode === 'demo') { etat.recoltesDemo = liste; return true; }
    try { localStorage.setItem(CLE_RECOLTES, JSON.stringify(liste)); return true; }
    catch (e) { return false; }
  }

  function lireHausses() {
    if (etat.mode === 'demo') return el('hausses').checked;
    try { return localStorage.getItem(CLE_HAUSSES) === '1'; } catch (e) { return false; }
  }

  /* --- Météo ------------------------------------------------------- */

  function adresse() {
    var commun = '?latitude=' + SITE.lat + '&longitude=' + SITE.lon + '&hourly=' + CHAMPS + '&timezone=Europe%2FParis';
    return etat.mode === 'demo'
      ? 'https://archive-api.open-meteo.com/v1/archive' + commun + '&start_date=' + DEMO_VEILLE + '&end_date=' + DEMO_FIN
      : 'https://api.open-meteo.com/v1/forecast' + commun + '&past_days=1&forecast_days=' + NB_JOURS;
  }

  function charger() {
    var numeroRequete = ++etat.requete;
    var maintenant = aujourdhuiParis();
    etat.aujourdhui = etat.mode === 'demo' ? DEMO_AUJOURDHUI : maintenant.jour;
    etat.chargement = true;
    etat.jours = [];
    etat.choisi = 0;
    afficherTout();

    fetch(adresse())
      .then(function (reponse) {
        if (!reponse.ok) throw new Error('HTTP ' + reponse.status);
        return reponse.json();
      })
      .then(function (donnees) {
        if (numeroRequete !== etat.requete) return;
        var heure = etat.mode === 'demo' ? 0 : maintenant.heure;
        etat.jours = construireJours(donnees.hourly, etat.aujourdhui, heure);
        if (!etat.jours.length) throw new Error('aucune donnée');
        etat.chargement = false;
        etat.erreur = false;
        afficherTout();
      })
      .catch(function () {
        if (numeroRequete !== etat.requete) return;
        etat.chargement = false;
        etat.erreur = true;
        afficherTout();
      });
  }

  /* --- Panneau du verdict ------------------------------------------ */

  function repeindre(panneau, verdict) {
    var ancien = panneau.dataset.verdict;
    if (ancien === verdict) return;
    var calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (calme || !panneau.animate || !ancien) { panneau.dataset.verdict = verdict; return; }
    var voile = document.createElement('div');
    voile.className = 'voile';
    voile.dataset.verdict = ancien;
    panneau.appendChild(voile);
    panneau.dataset.verdict = verdict;
    voile.animate(
      [{ clipPath: 'inset(0 0 0 0)' }, { clipPath: 'inset(0 0 0 100%)' }],
      { duration: 240, easing: 'cubic-bezier(0.16, 1, 0.3, 1)' }
    ).onfinish = function () { voile.remove(); };
  }

  function afficherVerdict() {
    var panneau = el('verdict');
    var prochain = el('prochain');
    prochain.hidden = true;
    el('reessayer').hidden = true;
    panneau.setAttribute('aria-busy', etat.chargement ? 'true' : 'false');

    if (etat.chargement || etat.erreur) {
      repeindre(panneau, etat.chargement ? 'loading' : 'error');
      el('verdict-titre').textContent = etat.chargement ? 'Lecture de la météo' : 'Météo indisponible';
      el('verdict-date').textContent = etat.chargement ? 'Un instant.' : 'La prévision n\u2019a pas pu être chargée.';
      el('verdict-raison').textContent = etat.chargement ? ''
        : 'Vérifiez la connexion internet, puis réessayez. Le journal des récoltes reste utilisable.';
      el('criteres').innerHTML = '';
      el('reessayer').hidden = !etat.erreur;
      return;
    }

    var j = etat.jours[etat.choisi];
    repeindre(panneau, j.verdict);
    el('verdict-titre').textContent = VERDICTS[j.verdict].titre;

    var quand = etat.choisi === 0 ? 'Aujourd\u2019hui, ' + dateLongue(j.jour) : dateLongue(j.jour);
    quand = quand.charAt(0).toUpperCase() + quand.slice(1);
    if (j.creneau && j.verdict !== 'off') {
      quand += ' · ' + (j.creneau.niveau === 2 ? 'meilleur créneau ' : 'créneau possible ') +
        j.creneau.debut + ' h – ' + j.creneau.fin + ' h';
    }
    el('verdict-date').textContent = quand;
    el('verdict-raison').textContent = raison(j);

    el('criteres').innerHTML = '';
    phrasesCriteres(j.criteres).forEach(function (c) {
      var li = document.createElement('li');
      li.className = 'critere';
      li.dataset.niveau = c.niveau;
      li.innerHTML = '<span class="critere-icone">' + ICONES[c.niveau] + '</span>' +
        '<span class="critere-nom"></span><span class="critere-etat"></span><span class="critere-phrase"></span>';
      li.querySelector('.critere-nom').textContent = c.nom;
      li.querySelector('.critere-etat').textContent = ETATS[c.niveau];
      li.querySelector('.critere-phrase').textContent = c.phrase;
      el('criteres').appendChild(li);
    });

    if (etat.choisi === 0 && j.verdict !== 'good' && j.verdict !== 'off') {
      var suivant = -1;
      etat.jours.forEach(function (autre, i) { if (suivant < 0 && i > 0 && autre.verdict === 'good') suivant = i; });
      prochain.hidden = false;
      prochain.disabled = suivant < 0;
      prochain.dataset.index = suivant;
      prochain.textContent = suivant < 0 ? 'Aucun bon jour dans les ' + etat.jours.length + ' jours à venir'
        : 'Prochain bon jour : ' + dateLongue(etat.jours[suivant].jour);
    }
  }

  /* --- Rangée de ruches -------------------------------------------- */

  function creerRuche(j, i) {
    var li = document.createElement('li');
    var bouton = document.createElement('button');
    bouton.type = 'button';
    bouton.className = 'ruche';
    bouton.dataset.verdict = j.verdict;
    bouton.dataset.index = i;
    bouton.setAttribute('aria-pressed', i === etat.choisi ? 'true' : 'false');
    var pluie = j.pluieJour < 0.1 ? 'sec' : mm(j.pluieJour);
    bouton.setAttribute('aria-label', dateLongue(j.jour) + ' : ' + VERDICTS[j.verdict].titre.toLowerCase() +
      ', ' + j.tmax + ' degrés, ' + (j.pluieJour < 0.1 ? 'pas de pluie' : mm(j.pluieJour) + ' de pluie'));
    bouton.innerHTML = '<span class="ruche-toit"></span><span class="ruche-jour"></span>' +
      '<span class="ruche-numero"></span><span class="ruche-verdict"></span><span class="ruche-meteo"></span>';
    bouton.querySelector('.ruche-jour').textContent = i === 0 ? 'Auj.' : formatDate(j.jour, { weekday: 'short' });
    bouton.querySelector('.ruche-numero').textContent = numero(j.jour);
    bouton.querySelector('.ruche-verdict').textContent = VERDICTS[j.verdict].court;
    bouton.querySelector('.ruche-meteo').textContent = j.tmax + '° · ' + pluie;
    li.appendChild(bouton);
    return li;
  }

  function afficherRuches() {
    var semaines = [el('ruches-1'), el('ruches-2')];
    semaines.forEach(function (liste) { liste.innerHTML = ''; });
    el('jours').dataset.etat = etat.chargement ? 'loading' : etat.erreur ? 'error' : 'ok';
    el('semaine-2').hidden = etat.jours.length <= 7;

    if (etat.chargement) {
      for (var k = 0; k < NB_JOURS; k++) {
        var vide = document.createElement('li');
        vide.innerHTML = '<span class="ruche ruche-attente"></span>';
        semaines[k < 7 ? 0 : 1].appendChild(vide);
      }
      el('semaine-2').hidden = false;
      return;
    }
    etat.jours.forEach(function (j, i) { semaines[i < 7 ? 0 : 1].appendChild(creerRuche(j, i)); });
  }

  /* --- Journal des récoltes ---------------------------------------- */

  function afficherJournal() {
    var recoltes = lireRecoltes();
    var derniere = recoltes[0];
    var compteur = el('compteur');
    el('note-demo').hidden = etat.mode !== 'demo';
    el('recolte-date').max = etat.aujourdhui;
    if (!el('recolte-date').value || el('recolte-date').value > etat.aujourdhui) el('recolte-date').value = etat.aujourdhui;

    if (!derniere) {
      compteur.dataset.vide = 'true';
      el('compteur-nombre').textContent = '–';
      el('compteur-texte').textContent = 'Aucune récolte notée. Enregistrez la première pour lancer le compteur de jours.';
    } else {
      var ecart = ecartJours(derniere.date, etat.aujourdhui);
      compteur.dataset.vide = 'false';
      el('compteur-nombre').textContent = ecart;
      el('compteur-texte').textContent = (ecart === 0 ? 'Récolte faite aujourd\u2019hui'
        : (ecart > 1 ? 'jours' : 'jour') + ' depuis la dernière récolte') + ', le ' +
        formatDate(derniere.date, { day: 'numeric', month: 'long', year: 'numeric' }) + '.';
    }

    var liste = el('recoltes');
    liste.innerHTML = '';
    el('recoltes-titre').hidden = recoltes.length === 0;
    recoltes.forEach(function (r) {
      var ecart = ecartJours(r.date, etat.aujourdhui);
      var li = document.createElement('li');
      li.className = 'tampon';
      li.innerHTML = '<span class="tampon-date"></span><span class="tampon-note"></span>' +
        '<span class="tampon-ecart"></span><button type="button" class="lien">Supprimer</button>';
      li.querySelector('.tampon-date').textContent = formatDate(r.date, { day: 'numeric', month: 'short', year: 'numeric' });
      li.querySelector('.tampon-note').textContent = r.note || 'Récolte';
      li.querySelector('.tampon-ecart').textContent = ecart === 0 ? 'aujourd\u2019hui' : 'il y a ' + ecart + ' j';
      var bouton = li.querySelector('button');
      bouton.dataset.id = r.id;
      bouton.setAttribute('aria-label', 'Supprimer la récolte du ' + dateLongue(r.date));
      liste.appendChild(li);
    });

    el('annulation').hidden = !etat.supprimee;
  }

  function messageFormulaire(texte) {
    el('recolte-erreur').textContent = texte;
    el('recolte-erreur').hidden = !texte;
    el('recolte-date').setAttribute('aria-invalid', texte ? 'true' : 'false');
  }

  function enregistrerRecolte(evenement) {
    evenement.preventDefault();
    var date = el('recolte-date').value;
    var recoltes = lireRecoltes().slice();
    if (!date) return messageFormulaire('Choisissez la date de la récolte.');
    if (date > etat.aujourdhui) return messageFormulaire('Cette date est dans le futur. Choisissez aujourd\u2019hui ou un jour passé.');
    if (recoltes.some(function (r) { return r.date === date; })) return messageFormulaire('Une récolte est déjà notée à cette date.');
    recoltes.push({ id: String(Date.now()), date: date, note: el('recolte-note').value.trim().slice(0, 80) });
    if (!ecrireRecoltes(recoltes)) return messageFormulaire('Le navigateur refuse d\u2019enregistrer (mode privé ou stockage plein).');
    messageFormulaire('');
    etat.supprimee = null;
    el('recolte-note').value = '';
    afficherJournal();
    afficherNourrissement();
  }

  /* --- Nourrissement ----------------------------------------------- */

  function afficherNourrissement() {
    var recoltes = lireRecoltes();
    var depuis = recoltes[0] ? ecartJours(recoltes[0].date, etat.aujourdhui) : null;
    if (etat.mode !== 'demo') el('hausses').checked = lireHausses();
    var conseil = conseilNourrissement(etat.aujourdhui, el('hausses').checked, depuis, etat.jours);
    el('nourrir').dataset.etat = conseil.etat;
    el('nourrir-titre').textContent = conseil.titre;
    el('nourrir-texte').textContent = conseil.texte;

    var frelons = conseilFrelons(etat.aujourdhui, etat.jours);
    el('frelons').dataset.etat = frelons.etat;
    el('frelons-titre').textContent = frelons.titre;
    el('frelons-texte').textContent = frelons.texte;
  }

  /* --- Ensemble ---------------------------------------------------- */

  function afficherTout() {
    document.querySelectorAll('[data-mode]').forEach(function (b) {
      b.setAttribute('aria-pressed', b.dataset.mode === etat.mode ? 'true' : 'false');
    });
    el('bandeau-demo').hidden = etat.mode !== 'demo';
    el('bandeau-texte').textContent = 'Exemple : météo réelle du ' + formatDate(DEMO_AUJOURDHUI, { day: 'numeric', month: 'long' }) +
      ' au ' + formatDate(DEMO_FIN, { day: 'numeric', month: 'long', year: 'numeric' }) +
      ', rejouée comme si le premier jour était aujourd\u2019hui.';
    afficherVerdict();
    afficherRuches();
    afficherJournal();
    afficherNourrissement();
  }

  function choisir(index) {
    if (index < 0 || index >= etat.jours.length) return;
    etat.choisi = index;
    afficherVerdict();
    // Le panneau peut être au-dessus de l'écran : on le ramène en vue.
    var panneau = el('verdict');
    if (panneau.getBoundingClientRect().top < 0) {
      var calme = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      panneau.scrollIntoView({ behavior: calme ? 'auto' : 'smooth', block: 'start' });
    }
    document.querySelectorAll('.ruche[data-index]').forEach(function (b) {
      b.setAttribute('aria-pressed', Number(b.dataset.index) === index ? 'true' : 'false');
    });
  }

  document.addEventListener('click', function (evenement) {
    var cible = evenement.target.closest('button');
    if (!cible) return;
    if (cible.dataset.mode && cible.dataset.mode !== etat.mode) {
      etat.mode = cible.dataset.mode;
      etat.supprimee = null;
      el('recolte-date').value = '';
      if (etat.mode === 'demo') el('hausses').checked = true;
      messageFormulaire('');
      charger();
    } else if (cible.classList.contains('ruche')) {
      choisir(Number(cible.dataset.index));
    } else if (cible.id === 'prochain') {
      choisir(Number(cible.dataset.index));
      var ruche = document.querySelector('.ruche[data-index="' + cible.dataset.index + '"]');
      if (ruche) ruche.focus();
    } else if (cible.id === 'reessayer') {
      charger();
    } else if (cible.dataset.id) {
      var recoltes = lireRecoltes();
      etat.supprimee = recoltes.filter(function (r) { return r.id === cible.dataset.id; })[0] || null;
      ecrireRecoltes(recoltes.filter(function (r) { return r.id !== cible.dataset.id; }));
      afficherJournal();
      afficherNourrissement();
      el('annuler').focus();
    } else if (cible.id === 'annuler' && etat.supprimee) {
      ecrireRecoltes(lireRecoltes().concat([etat.supprimee]));
      etat.supprimee = null;
      afficherJournal();
      afficherNourrissement();
    }
  });

  el('formulaire').addEventListener('submit', enregistrerRecolte);
  el('hausses').addEventListener('change', function () {
    if (etat.mode !== 'demo') {
      try { localStorage.setItem(CLE_HAUSSES, el('hausses').checked ? '1' : '0'); } catch (e) { /* stockage indisponible */ }
    }
    afficherNourrissement();
  });

  charger();
})();
