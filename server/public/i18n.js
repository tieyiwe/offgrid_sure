// Landing page language: English (default) and French. Picks the browser language once,
// remembers the visitor's choice on their device only, and swaps text in place.
(function () {
  'use strict';
  var FR = {
    skip: 'Aller au contenu',
    'nav.features': 'Fonctions', 'nav.how': 'Fonctionnement', 'nav.pricing': 'Tarifs', 'nav.faq': 'FAQ', 'nav.guides': 'Guides',
    'what.title': 'Qu’est-ce qu’OffgridSure ?',
    'what.p1': 'OffgridSure est une app de cartes d’urgence pensée pour fonctionner hors ligne, aux États-Unis. Vous téléchargez la carte de votre État une fois ; ensuite, la recherche d’adresses, le guidage pas à pas, « Rentrer chez moi », les hôpitaux et abris les plus proches, le fil d’Ariane et l’écran SOS fonctionnent sur votre téléphone sans réseau ni internet.',
    'what.p2': 'Elle fonctionne dans votre navigateur et s’installe sur iPhone et Android comme une app. Les cartes viennent d’OpenStreetMap, jamais de Google Maps. Pas de compte, pas de pistage, pas de statistiques personnelles : tout ce qui est personnel reste sur votre appareil.',
    'cta.open': 'Ouvrir l’app', 'cta.try': 'Essayer l’app web', 'cta.stores': 'Apps iPhone et Android bientôt disponibles',
    'hero.pill': 'Fonctionne sans aucun réseau',
    'hero.title': 'Sans réseau, toujours sûr du chemin.',
    'hero.lead': 'OffgridSure garde sur votre téléphone les cartes, les itinéraires, les hôpitaux et abris les plus proches et un SMS de détresse, pour qu’ils fonctionnent pendant les pannes, les tempêtes et en zone blanche. Téléchargez votre État une fois, puis passez entièrement hors ligne.',
    'hero.fine': 'Disponible : 45 États et Washington D.C. La Californie, l’Oregon, l’État de Washington, l’Alaska et Hawaï arrivent bientôt.',
    'facts.a1': '0 barre', 'facts.a2': 'nécessaire après le téléchargement',
    'facts.b1': '1 geste', 'facts.b2': 'pour l’itinéraire vers chez vous',
    'facts.c1': '3 secondes', 'facts.c2': 'd’appui pour envoyer votre position',
    'why.title': 'Pourquoi il vous faut OffgridSure maintenant',
    'why.spy.tag': 'Panne et piratage · novembre 2026',
    'why.spy.t': 'Même la NSA et le FBI ont été touchés.',
    'why.spy.d': 'Le réseau classifié de la NSA a été perturbé pendant environ trois jours lors d’une maintenance. Quelques jours plus tard, le FBI enquêtait sur un piratage apparent de sa base de données criminelles nationale.',
    'why.quake.tag': 'Séisme · 28 novembre 2026',
    'why.quake.t': 'Los Angeles vient de recevoir un avertissement.',
    'why.quake.d': 'Un séisme de magnitude 5,0 a frappé au large de Manhattan Beach, le plus fort de la région depuis plus de dix ans, suivi de plus de 140 répliques.',
    'why.out.tag': 'Pannes et coupures',
    'why.out.t': 'Tout peut s’éteindre en quelques secondes.',
    'why.out.d': 'En novembre 2026, une seule semaine de pannes a paralysé des banques, le trafic aérien et de grands services en ligne aux États-Unis. En avril 2025, presque toute l’Espagne et le Portugal ont perdu le courant d’un coup.',
    'why.canada.tag': 'Cyberattaque · décembre 2026',
    'why.canada.t': 'Le gouvernement du Canada a été piraté.',
    'why.canada.d': 'Le premier ministre Carney a confirmé un vol de données lors d’une cyberattaque soupçonnée d’être assistée par l’IA. Si un gouvernement du G7 peut être piraté, vos services aussi.',
    'why.grid.tag': 'Attaque contre le réseau électrique',
    'why.grid.t': 'Des pirates s’en sont pris à l’électricité d’un pays.',
    'why.grid.d': 'Une cyberattaque coordonnée a frappé une trentaine de sites liés au réseau électrique polonais. Quand le courant tombe, les antennes relais suivent.',
    'why.gov.tag': 'Les gouvernements vous demandent de vous préparer',
    'why.gov.t': 'L’Europe prépare sa population au pire.',
    'why.gov.d': 'L’Union européenne demande à ses 450 millions d’habitants d’être prêts à tenir au moins 72 heures par eux-mêmes. Aux États-Unis, la FEMA invite chaque famille à préparer un kit et un plan.',
    'why.close1': 'Vous ne choisissez pas quand surviendra la prochaine panne, attaque ou catastrophe.',
    'why.close2': 'Vous pouvez choisir d’avoir déjà vos cartes, l’hôpital le plus proche et le chemin du retour sur votre téléphone.',
    'why.sources': 'Sources',
    'features.eyebrow': 'Conçu pour les jours difficiles',
    'features.title': 'Tout ce qu’il faut quand le réseau a disparu',
    'f1.t': 'Cartes et itinéraires hors ligne', 'f1.d': 'Recherchez adresses et lieux, et obtenez un guidage vocal en voiture ou à pied, entièrement calculé sur votre téléphone.',
    'f2.t': 'L’aide la plus proche', 'f2.d': 'Hôpitaux, urgences, abris, pharmacies, eau potable, carburant, police et pompiers, triés par distance, avec un bouton d’appel quand le numéro est connu.',
    'f3.t': 'Rentrer chez moi', 'f3.d': 'Un seul geste depuis l’accueil lance l’itinéraire vers chez vous. Si vous quittez la route, il recalcule hors ligne.',
    'f4.t': 'SOS par SMS', 'f4.d': 'Maintenez 3 secondes pour envoyer votre position GPS et votre carte d’urgence à vos contacts SOS (3 à 10 selon votre offre). Les SMS passent souvent quand les données mobiles ne passent plus.',
    'f5.t': 'Fil d’Ariane', 'f5.d': 'Enregistrez votre trajet et revenez à votre point de départ.',
    'f7.t': 'Mode Préparation aux urgences', 'f7.d': 'Avant une tempête ou une panne : une liste de vérification, des itinéraires vers l’hôpital, l’abri le plus proche et chez vous préparés à l’avance, un économiseur de batterie et une liste de provisions pour 3 jours basée sur Ready.gov.',
    'f6.t': 'Carte d’urgence et outils', 'f6.d': 'Groupe sanguin, allergies et point de rendez-vous familial au même endroit, plus une lampe, une alarme sonore et les gestes de premiers secours.',
    'vs.eyebrow': 'OffgridSure ou Google Maps hors ligne', 'vs.title': 'Le réseau tombe. Qu’est-ce qui marche encore ?',
    'vs.lead': 'Google Maps peut enregistrer des zones pour conduire hors ligne. En situation d’urgence, il en faut plus.',
    'vs.on': 'Réseau', 'vs.off': 'Aucun service', 'vs.col.f': 'Fonction', 'vs.col.g': 'Google Maps hors ligne',
    'vs.yes': 'Oui', 'vs.no': 'Non', 'vs.limited': 'Limité',
    'vs.r1': 'Itinéraires en voiture', 'vs.r2': 'Itinéraires à pied', 'vs.r2g': 'Voiture seulement',
    'vs.r3': 'Fil d’Ariane pour revenir sur vos pas', 'vs.r4': 'SMS de détresse avec votre position GPS',
    'vs.r5': 'Abris, eau et hôpitaux triés par distance', 'vs.r6': 'Fiche d’urgence : groupe sanguin, allergies, point de rendez-vous',
    'vs.r7': 'Tout votre État en un seul téléchargement', 'vs.r7g': 'Zones de taille limitée',
    'vs.r8': 'Mode Préparation avant une tempête', 'vs.replay': 'Perdre le réseau à nouveau',
    'vs.note': 'D’après l’aide de Google sur les cartes hors ligne, décembre 2026. Google Maps est une marque de Google LLC ; OffgridSure n’est pas affilié à Google et n’utilise que des données OpenStreetMap.',
    'screens.eyebrow': 'La vraie app, réseau coupé', 'screens.title': 'Calme, clair, à portée de main',
    'screens.home': 'Rentrer chez moi, SOS et aide à proximité', 'screens.route': 'Itinéraires calculés sur votre téléphone',
    'screens.help': 'Les hôpitaux les plus proches, triés par distance', 'screens.sos': 'SOS, carte d’urgence et outils',
    'how.eyebrow': 'Fonctionnement', 'how.title': 'Prêt avant d’en avoir besoin',
    'how.s1t': 'Téléchargez votre État', 'how.s1d': 'Choisissez votre État (l’app le suggère) et téléchargez en Wi-Fi. La taille s’affiche avant de commencer.',
    'how.s2t': 'Testez en mode avion', 'how.s2d': 'Activez le mode avion et cherchez l’hôpital le plus proche. Tout fonctionne.',
    'how.s3t': 'Comptez dessus le moment venu', 'how.s3d': 'Panne, tempête ou zone blanche : cartes, itinéraires, aide à proximité et SOS continuent de fonctionner. Les mises à jour arrivent en un geste quand vous êtes de nouveau en ligne.',
    'privacy.title': 'Votre position ne quitte jamais votre téléphone',
    'privacy.d': 'Pas de compte, pas de pistage, pas de publicité. Recherches, itinéraires, trajet, carte d’urgence et contacts restent sur votre appareil. L’app ne télécharge que des données cartographiques publiques d’OpenStreetMap.',
    'pricing.eyebrow': 'Tarifs', 'pricing.title': 'Payez une fois. Ça marche hors ligne.',
    'plan.once': 'une fois', 'plan.popular': 'Le plus choisi',
    'plan.e.t': 'Essentiel', 'plan.e.type': 'Pour votre État', 'plan.e.cta': 'Choisir Essentiel',
    'plan.e.1': 'La carte d’1 État, 100 % hors ligne', 'plan.e.2': '3 contacts SOS prévenus avec votre position', 'plan.e.3': 'Recherche et guidage pas à pas hors ligne', 'plan.e.4': 'Mode Préparation et carte d’urgence', 'plan.e.5': 'Restauration sur 1 téléphone avec votre code',
    'plan.f.t': 'Famille', 'plan.f.type': 'Pour tout le foyer', 'plan.f.cta': 'Choisir Famille',
    'plan.f.1': 'Les cartes de 5 États qui fonctionnent ensemble', 'plan.f.2': '5 contacts SOS prévenus avec votre position', 'plan.f.3': 'Itinéraires d’un État à l’autre entre vos cartes', 'plan.f.4': 'Recherche et guidage pas à pas hors ligne', 'plan.f.5': 'Jusqu’à 5 téléphones de la famille',
    'plan.n.t': 'National', 'plan.n.type': 'Couvert partout où vous allez', 'plan.n.cta': 'Choisir National',
    'plan.n.1': 'Les cartes de tous les États américains', 'plan.n.2': '10 contacts SOS prévenus avec votre position', 'plan.n.3': 'Itinéraires d’un État à l’autre, d’une côte à l’autre', 'plan.n.4': 'Recherche et guidage pas à pas hors ligne', 'plan.n.5': 'Jusqu’à 10 téléphones',
    'plan.e.trail': 'Fil d’Ariane : retracez exactement votre chemin', 'plan.f.trail': 'Fil d’Ariane : retracez exactement votre chemin', 'plan.n.trail': 'Fil d’Ariane : retracez exactement votre chemin',
    'plan.note': 'Sans abonnement, sans compte. Paiement sécurisé par Stripe : vos données de carte ne parviennent jamais à OffgridSure. Votre reçu contient un code de restauration pour réinstaller sans repayer.',
    'free.t': 'Gratuit dans toutes les offres, jamais bloqué',
    'free.d': 'SOS · Rentrer chez moi · Aide la plus proche · Carte d’urgence · Boussole',
    'free.pledge': 'Nous n’augmentons jamais les prix à cause d’une catastrophe. Les cartes achetées fonctionnent hors ligne, même si la vérification de licence ne peut pas se connecter.',
    'faq.eyebrow': 'FAQ', 'faq.title': 'Questions',
    q1: 'Ça fonctionne vraiment sans internet ?', a1: 'Oui. Une fois votre État téléchargé, la carte, la recherche d’adresses, les itinéraires, l’aide la plus proche, le trajet et la carte d’urgence fonctionnent sur votre téléphone sans aucune connexion.',
    q2: 'Le SOS a-t-il besoin de données mobiles ?', a2: 'Non. Le SOS utilise les SMS classiques, qui passent souvent quand les données ne passent plus. Sans aucun réseau mobile, aucun téléphone ne peut envoyer de SMS ; vos cartes, votre trajet et votre carte d’urgence restent utilisables, et vous pouvez toujours essayer d’appeler le 911.',
    q3: 'Quels États sont disponibles ?', a3: '45 États et Washington D.C. aujourd’hui. La Californie, l’Oregon et l’État de Washington arrivent, puis l’Alaska et Hawaï. Téléchargez la carte de votre État et ajoutez-en d’autres à tout moment : elles fonctionnent ensemble hors ligne.',
    q4: 'Quelle est la taille du téléchargement ?', a4: 'Cela dépend de l’État : le Maryland fait environ 280 Mo. L’app affiche la taille avant de télécharger, et télécharge en Wi-Fi par défaut.',
    q5: 'Comment se font les mises à jour ?', a5: 'Quand vous êtes en ligne, l’app vérifie s’il existe de nouvelles cartes et affiche un bouton Mettre à jour. La nouvelle carte se télécharge à côté de l’ancienne, est vérifiée, puis la remplace. Vous ne supprimez jamais rien vous-même.',
    q6: 'Quels appareils sont pris en charge ?', a6: 'iPhone, iPad, téléphones et tablettes Android. Vous pouvez déjà installer l’app web sur votre écran d’accueil ; les apps des stores arrivent.',
    q7: 'D’où viennent les données cartographiques ?', a7: 'D’OpenStreetMap, la carte libre construite par des bénévoles du monde entier. Nous n’utilisons jamais les données de Google Maps.',
    q8: 'OffgridSure me piste-t-il ?', a8: 'Non. Pas de compte, pas de pistage, pas de publicité, pas de statistiques personnelles. Votre position, vos recherches, itinéraires, trajet, carte d’urgence et contacts restent sur votre téléphone.',
    q9: 'Ça fonctionne pendant une panne de courant ?', a9: 'Oui, tant que votre téléphone a de la batterie. Une fois votre État téléchargé, l’app n’a besoin ni des antennes relais ni d’internet. Le mode Préparation ajoute un économiseur de batterie.',
    q10: 'J’ai un nouveau téléphone. Comment récupérer mes cartes ?', a10: 'Utilisez le code de restauration de votre e-mail de reçu. Dans l’app, ouvrez l’écran des offres, touchez « J’ai un code de restauration », saisissez-le et touchez Débloquer. Code perdu ? Touchez « Code perdu ? » et nous vous renverrons votre reçu. Essentiel fonctionne sur 1 téléphone, Famille sur 5 et National sur 10.',
    q11: 'Comment contacter le support ?', a11: 'Dans l’app, touchez « Contacter le support » dans l’onglet Moi ou Cartes, ou écrivez à info@offgridsure.com. Nous répondons par e-mail.',
    'faq.more': 'Toutes les questions et réponses (en anglais)',
    'foot.guides': 'Guides (en anglais)', 'g.0': 'Cartes hors ligne pour les urgences', 'g.1': 'Naviguer sans réseau', 'g.2': 'Comment fonctionne la navigation hors ligne', 'g.3': 'Checklist panne de courant', 'g.4': 'Itinéraires d’évacuation', 'g.5': 'Se préparer aux ouragans', 'g.6': 'Se préparer aux séismes', 'g.7': 'Évacuation en cas de feu de forêt', 'g.8': 'Checklist du sac d’urgence', 'g.9': 'Navigation hors réseau', 'g.10': 'FAQ OffgridSure',
    'final.title': 'Préparez-vous tant que vous avez du réseau',
    'foot.osm': 'Données cartographiques © les contributeurs d’OpenStreetMap', 'foot.privacy': 'Aucun pistage. Aucun cookie.',
    'foot.product': 'OffgridSure est un produit de Tiblogics, une division de Tilo Group LLC', 'foot.privacyLink': 'Confidentialité', 'foot.termsLink': 'Conditions',
    'alt.nav': 'Guidage pas à pas hors ligne dans OffgridSure', 'alt.home': 'Accueil avec Rentrer chez moi, SOS et aide à proximité',
    'alt.route': 'Itinéraire vers un hôpital calculé sur le téléphone', 'alt.help': 'Liste des hôpitaux les plus proches avec boutons appeler et itinéraire',
    'alt.sos': 'Écran SOS avec carte d’urgence et outils'
  };

  var EN = {};
  document.querySelectorAll('[data-i18n]').forEach(function (el) { EN[el.dataset.i18n] = el.textContent; });
  document.querySelectorAll('[data-i18n-alt]').forEach(function (el) { EN[el.dataset.i18nAlt] = el.getAttribute('alt'); });
  var TITLE = { en: document.title, fr: 'OffgridSure : cartes d’urgence hors ligne' };

  function apply(lang) {
    var dict = lang === 'fr' ? FR : EN;
    document.documentElement.lang = lang;
    document.title = TITLE[lang];
    document.querySelectorAll('[data-i18n]').forEach(function (el) {
      var v = dict[el.dataset.i18n];
      if (v) el.textContent = v;
    });
    document.querySelectorAll('[data-i18n-alt]').forEach(function (el) {
      var v = dict[el.dataset.i18nAlt];
      if (v) el.setAttribute('alt', v);
    });
    var btn = document.getElementById('lang');
    btn.textContent = lang === 'fr' ? 'EN' : 'FR';
    btn.setAttribute('aria-label', lang === 'fr' ? 'English' : 'Français');
  }

  var lang = 'en';
  try { lang = localStorage.getItem('lang') || (navigator.language || '').slice(0, 2); } catch (e) { /* storage blocked */ }
  if (lang !== 'fr') lang = 'en';
  apply(lang);
  document.getElementById('lang').addEventListener('click', function () {
    lang = lang === 'fr' ? 'en' : 'fr';
    try { localStorage.setItem('lang', lang); } catch (e) { /* storage blocked */ }
    apply(lang);
  });
  document.getElementById('year').textContent = String(new Date().getFullYear());
})();
