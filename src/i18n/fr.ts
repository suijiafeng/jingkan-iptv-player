import type { MessageKey } from "./zhHans";

export const fr = {
  "source.disabledSelection": "Désactivée · Sélection {visible} / {count}",
  "source.hidePlaying": "Masquer la chaîne en cours peut interrompre la lecture.",
  "source.updatedPlaylist": "Liste mise à jour",
  "source.keptSelection": "Sélection des chaînes conservée",
  "source.playlistDelta": "Chaînes ajoutées {added} · Retirées {removed}",
  "source.sameChannels": "Aucune chaîne ajoutée ou retirée",
  "source.viewAdded": "Voir les ajouts",
  "source.addedOnly": "Nouvelles chaînes uniquement",
  "source.saveBeforeRefresh": "Enregistrez la sélection avant la mise à jour",
  "source.removed": "Retirée de la liste",
  "source.playbackStopped": "Aucun autre flux disponible. Lecture arrêtée.",
  "source.playbackSwitched": "Passage à un autre flux",
  "settings.playback": "Lecture",
  "settings.network": "Réseau",
  "settings.logoPaused": "En pause jusqu’à autorisation du réseau",
  "settings.miniNext": "La lecture s’arrêtera la prochaine fois que vous quitterez le lecteur",
  "settings.backupHint": "La sauvegarde comprend les sources, chaînes, favoris, thème, langue et préférences de lecture. La restauration efface l’historique et réinitialise les autorisations du réseau et des logos.",
  "about.details": "Informations sur l’application",
  "source.selectionSaved": "Sélection enregistrée",
  "source.added": "Source ajoutée",
  "source.deleted": "Source supprimée",
  "source.inactive": "Désactivée",
  "source.importStopped": "Lecture arrêtée. Votre saisie a été conservée.",
  "source.refreshStopped": "Mise à jour arrêtée. La liste reste inchangée.",
  "source.confirmHideAll": "Toutes les chaînes de cette source seront masquées. Sélectionnez-les à nouveau pour retrouver vos favoris.",
  "source.subscription": "Abonnement",
  "source.local": "Local",
  "source.shown": "Visibles {visible} / {count}",
  "source.availability": "Disponibilité des flux",
  "source.linkResults": "Résultats du nouveau lien",
  "source.checkedPending": "Vérifié, non enregistré",
  "source.replaceHint": "L’abonnement sera remplacé une fois la nouvelle liste chargée.",
  "source.saveLink": "Enregistrer le lien",
  "source.saved": "Source enregistrée",
  "source.settings": "Réglages de la source",
  "source.basic": "Informations générales",
  "source.channels": "Chaînes et flux",
  "source.validate": "Valider le lien et vérifier les flux",
  "source.noPlayable": "Aucun flux disponible. Vérifiez le lien ou le réseau. La source initiale reste inchangée.",
  "source.replaceTitle": "Enregistrer le nouveau lien ?",
  "source.replaceBody": "Le lien et la liste seront remplacés. Les résultats et la sélection seront enregistrés.",
  "source.refreshHint": "La mise à jour conserve votre sélection sans vérifier les flux.",
  "source.stopWarning": "Désactiver cette source peut interrompre la lecture.",
  "source.saveTogether": "Enregistrez les modifications dans les réglages de la source.",
  "update.packageSize": "{size} Mio",
  "update.error.delta": "La mise à jour différentielle a échoué. Téléchargez le paquet complet pour continuer.",
  "update.downloadFull": "Télécharger le paquet complet",
  "sleep.started": "Minuterie démarrée.",
  "sleep.extended": "30 minutes ajoutées.",
  "sleep.cancelled": "Minuterie annulée. La lecture continue.",
  "sleep.remaining": "Temps restant : {count} min",
  "sleep.save": "Enregistrer la durée",
  "sleep.update": "Modifier la minuterie",
  "sleep.stopTime": "Arrêt de la lecture à",
  "sleep.duration": "Durée préférée",
  "sleep.reminder": "Rappel 1 minute avant la fin",
  "sleep.idleHint": "Revenez ici pendant la lecture pour démarrer la minuterie",
  "sleep.saveFailed": "Impossible d’enregistrer la durée. Réessayez.",
  "sleep.close": "Fermer le panneau",
  "sleep.title": "Minuterie de veille",
  "sleep.off": "Désactivée",
  "sleep.minutes": "{count} min",
  "sleep.custom": "Personnaliser",
  "sleep.hoursField": "Heures",
  "sleep.minutesField": "Minutes",
  "sleep.customHint": "Indiquez de 1 minute à 8 heures, avec 0 à 59 dans le champ des minutes.",
  "sleep.preview": "Arrêt prévu à {time}",
  "sleep.activeUntil": "{count} min restantes · Arrêt à {time}",
  "sleep.start": "Démarrer la minuterie",
  "sleep.cancel": "Annuler la minuterie",
  "sleep.warning": "La lecture s’arrêtera dans 1 minute.",
  "sleep.extend": "Ajouter 30 minutes",
  "sleep.stopped": "La minuterie est terminée. La lecture a été arrêtée.",
  "tvInstall.title": "Installer sur le téléviseur",
  "tvInstall.endpoint": "Adresse IP et port du téléviseur",
  "tvInstall.placeholder": "IP de la TV",
  "tvInstall.release": "Jingkan pour TV {version} · {size}",
  "tvInstall.choose": "Choisir un APK",
  "tvInstall.change": "Changer d’APK",
  "tvInstall.source": "Source de l’APK",
  "tvInstall.preload": "Télécharger la version TV",
  "tvInstall.pickApk": "Choisir un APK local",
  "tvInstall.localFile": "Sélectionnez un fichier APK sur votre téléphone",
  "tvInstall.localHint":
    "Utilisez un APK complet de Jingkan pour TV portant la même signature que Jingkan. Vous pouvez l’enregistrer avant de vous connecter au téléviseur.",
  "tvInstall.saved": "Enregistré sur le téléphone · {version} · {size}",
  "tvInstall.clearSaved": "Supprimer la copie locale",
  "tvInstall.reading": "Lecture de l’APK…",
  "tvInstall.saving": "Enregistrement de l’APK…",
  "tvInstall.offline":
    "La version en ligne est indisponible. Vous pouvez utiliser un APK local.",
  "tvInstall.network":
    "Connectez votre téléphone et votre téléviseur au même réseau domestique de confiance.",
  "tvInstall.setup":
    "Activez le débogage ADB sur le téléviseur. Sur un modèle Xiaomi, cherchez cette option dans « Paramètres → Compte et sécurité ».",
  "tvInstall.find": "Rechercher des appareils à proximité",
  "tvInstall.finding": "Recherche",
  "tvInstall.nearby": "À portée",
  "tvInstall.searching": "Recherche de téléviseurs sur ce réseau…",
  "tvInstall.searchEmpty":
    "Aucun appareil trouvé. Activez la diffusion sur le téléviseur ou saisissez son adresse IP.",
  "tvInstall.searchFailed":
    "Échec de la recherche. Vérifiez les autorisations d’accès au réseau local ou saisissez l’adresse IP.",
  "tvInstall.address": "Adresse IP du téléviseur",
  "tvInstall.port": "Port ADB",
  "tvInstall.portHint":
    "Le port par défaut est 5555. Le débogage sans fil avec code d’association n’est pas encore pris en charge.",
  "tvInstall.confirmTitle": "Installer Jingkan pour TV {version} ?",
  "tvInstall.confirmBodyLocal":
    "L’APK local vérifié sera envoyé à l’adresse {address}. Autorisez cette demande de débogage sur le téléviseur.",
  "tvInstall.confirm": "Confirmer l’installation",
  "tvInstall.loading": "Recherche de la version TV…",
  "tvInstall.downloading": "Téléchargement de la version TV…",
  "tvInstall.connecting":
    "Connexion au téléviseur… Acceptez la demande de débogage sur le téléviseur.",
  "tvInstall.installing":
    "Installation en cours… Gardez le téléphone et le téléviseur connectés au réseau.",
  "tvInstall.success": "Jingkan pour TV est installé",
  "tvInstall.finish":
    "Ouvrez Jingkan sur le téléviseur. Désactivez le débogage ADB une fois l’opération terminée.",
  "tvInstall.error.manifest":
    "Impossible d’obtenir les informations sur la version TV. Vérifiez votre connexion et réessayez.",
  "tvInstall.error.address":
    "Saisissez l’adresse IPv4 locale du téléviseur et un port valide.",
  "tvInstall.error.download":
    "Échec du téléchargement de la version TV. Vérifiez la connexion et l’espace disponible sur le téléphone, puis réessayez.",
  "tvInstall.error.local":
    "Impossible de lire ou d’enregistrer l’APK. Vérifiez le fichier et l’espace disponible sur le téléphone.",
  "tvInstall.error.importTimeout":
    "Le délai de lecture de l’APK a expiré. Enregistrez le fichier sur votre téléphone, puis sélectionnez-le à nouveau.",
  "tvInstall.error.verify":
    "Échec de la vérification. Utilisez l’APK complet de Jingkan pour TV avec une signature valide de Jingkan.",
  "tvInstall.error.connect":
    "Impossible de se connecter au téléviseur. Vérifiez son adresse IP, le port et les paramètres de débogage ADB.",
  "tvInstall.error.denied":
    "Le téléviseur n’a pas autorisé la connexion. Réessayez et sélectionnez « Autoriser » sur le téléviseur.",
  "tvInstall.error.install":
    "Échec de l’installation. Vérifiez l’espace disponible et les restrictions d’installation du téléviseur.",
  "tvInstall.error.incompatible":
    "Ce paquet n’est pas compatible avec votre téléviseur.",
  "tvInstall.error.newer":
    "La version du téléviseur est plus récente que celle de l’APK sélectionné. Choisissez un APK plus récent.",
  "tvInstall.error.network":
    "Connectez le téléphone au même réseau domestique que le téléviseur, puis réessayez.",
  "update.check": "Rechercher une mise à jour",
  "update.currentVersion": "Version actuelle",
  "update.title": "Mise à jour de l’application",
  "update.unsupportedPlatform":
    "Cette plateforme ne permet pas la mise à jour depuis l’application.",
  "update.error.notConfigured":
    "Le service de mise à jour n’est pas configuré.",
  "update.error.unpublished":
    "Aucune mise à jour publiée pour le moment. Réessayez plus tard.",
  "update.error.manifest": "Les informations de mise à jour sont incomplètes.",
  "update.error.server":
    "Le service de mise à jour est indisponible. Réessayez plus tard.",
  "update.error.network":
    "La recherche a échoué. Vérifiez votre connexion et réessayez.",
  "update.error.timeout":
    "La recherche a expiré. Vérifiez votre connexion et réessayez.",
  "update.error.unsupportedBuild":
    "Cette installation ne permet pas la mise à jour intégrée. Installez la version officielle.",
  "update.error.packageMismatch":
    "Cette mise à jour ne correspond pas à l’application installée.",
  "update.error.androidVersion":
    "La mise à jour nécessite une version plus récente d’Android.",
  "update.error.architecture":
    "La nouvelle version ne prend pas en charge le processeur de cet appareil.",
  "update.error.download":
    "Échec du téléchargement. Vérifiez la connexion et l’espace disponible.",
  "update.error.downloadTimeout":
    "Le téléchargement a expiré. Vérifiez votre connexion et réessayez.",
  "update.error.cancel": "L’annulation du téléchargement a échoué. Réessayez.",
  "update.error.permissionStatus":
    "Impossible de vérifier l’autorisation d’installation. Revenez et réessayez.",
  "update.error.permissionRequired":
    "Autorisez Jingkan à installer des applications.",
  "update.error.checksum":
    "Échec de la vérification du paquet. Téléchargez-le à nouveau.",
  "update.error.incomplete":
    "Le téléchargement du paquet est incomplet. Relancez-le.",
  "update.error.wrongPackage":
    "Le paquet appartient à une autre application. Mise à jour arrêtée.",
  "update.error.wrongVersion":
    "La version du paquet ne convient pas. Mise à jour arrêtée.",
  "update.error.wrongSignature":
    "La signature du paquet diffère de celle de l’application. Mise à jour arrêtée.",
  "update.error.openSettings":
    "Impossible d’ouvrir les autorisations. Autorisez l’installation dans les réglages système.",
  "update.error.openInstaller":
    "Impossible d’ouvrir le programme d’installation. Réessayez.",
  "update.error.serviceUnavailable":
    "Le service de téléchargement ou d’installation est indisponible. Vérifiez les réglages système.",
  "update.error.generic": "Échec de la mise à jour. Réessayez plus tard.",
  "update.recheck": "Rechercher à nouveau",
  "update.checking": "Recherche en cours…",
  "update.cancelCheck": "Annuler la recherche",
  "update.current": "L’application est à jour",
  "update.available": "Nouvelle version disponible",
  "update.download": "Télécharger la mise à jour",
  "update.downloading": "Téléchargement en cours…",
  "update.cancelDownload": "Annuler le téléchargement",
  "update.verifying": "Vérification du paquet…",
  "update.cancel": "Annuler la mise à jour",
  "update.ready": "Mise à jour prête",
  "update.install": "Installer la mise à jour",
  "update.permissionRequired": "Autorisation d’installation requise",
  "update.allowInstall": "Autoriser l’installation",
  "update.openingInstaller": "Ouverture du programme d’installation…",
  "update.installerOpened": "Programme d’installation ouvert",
  "update.reopenInstaller": "Rouvrir le programme d’installation",
  "update.incomplete": "Mise à jour inachevée",
  "update.redownload": "Télécharger à nouveau",
  "update.retryInstall": "Réessayer l’installation",
  "update.releaseNotes": "Notes de version",
  "update.notificationTitle": "Mise à jour de Jingkan",
  "update.notificationDescription": "Téléchargement du paquet d’installation",
  "favorite.removeNamed": "Retirer {channelName} des favoris",
  "favorite.addNamed": "Ajouter {channelName} aux favoris",
  "history.removeFailed":
    "Impossible de supprimer cette entrée de l’historique. Réessayez.",
  "history.clearFailed": "Impossible d’effacer l’historique. Réessayez.",
  "app.name": "Jingkan TV",
  "app.screenFailed": "Impossible d’afficher cette page",
  "app.screenFailedHint":
    "Rouvrez la page. Vos sources et favoris restent sur l’appareil.",
  "app.reopen": "Rouvrir la page",
  "channel.unreachable": "Connexion indisponible",
  "channel.removed": "Cette chaîne ne figure plus dans la liste",
  "history.entryLabel": "{channelName}, historique",
  "player.currentChannelSuffix": ", chaîne actuelle",
  "player.play": "Lire",
  "history.deleteEntry": "Retirer {channelName} de l’historique",
  "history.removeEntry": "Retirer",
  "history.removeEntryDescription":
    "Seule cette entrée sera retirée de l’historique. Vos chaînes et favoris seront conservés.",
  "common.delete": "Supprimer",
  "favorite.remove": "Retirer des favoris",
  "navigation.favorites": "Favoris",
  "filter.all": "Tout",
  "filter.allGroups": "Tout (groupe)",
  "common.dismiss": "Fermer le message",
  "common.back": "Retour",
  "backup.error.invalid":
    "Sauvegarde invalide ou incomplète. Choisissez une sauvegarde exportée depuis Jingkan TV.",
  "backup.error.tooLarge": "La sauvegarde dépasse 32 Mo.",
  "backup.error.unsupportedVersion":
    "Version de sauvegarde incompatible. Mettez Jingkan TV à jour et réessayez.",
  "playlist.read.cancelled": "Importation annulée",
  "playlist.read.timeout":
    "Délai de lecture dépassé. Vérifiez votre connexion.",
  "playlist.read.playlistTooLarge":
    "La liste dépasse {maxMiB} Mo. Scindez-la avant de l’importer.",
  "playlist.read.encoding":
    "Encodage inconnu. Enregistrez le fichier en UTF-8.",
  "playlist.read.networkPermission": "Autorisez d’abord l’accès au réseau",
  "playlist.read.forbidden":
    "Accès refusé. Demandez au fournisseur si le lien a expiré.",
  "playlist.read.notFound": "Liste introuvable. Vérifiez le lien.",
  "playlist.read.server":
    "Le serveur ne répond pas (code {statusCode}). Réessayez plus tard.",
  "playlist.read.sizeLimit": "La liste dépasse {maxMiB} Mo",
  "playlist.read.emptyResponse":
    "Le serveur n’a renvoyé aucun contenu. Vérifiez le lien.",
  "playlist.read.connectionTimeout":
    "Délai de connexion ou de lecture dépassé. Réessayez.",
  "playlist.read.incomplete":
    "Lecture incomplète. Vérifiez la connexion ou le lien.",
  "playlist.read.inaccessible":
    "Fichier inaccessible. Sélectionnez-le à nouveau.",
  "playlist.read.fileTooLarge":
    "Le fichier dépasse {maxMiB} Mo. Choisissez un fichier plus petit.",
  "library.error.duplicateUrl":
    "Cette adresse d’abonnement est déjà utilisée par une autre source.",
  "library.error.sourceDeleted": "La source a été supprimée.",
  "library.error.refreshSuperseded":
    "Une autre actualisation a remplacé celle-ci. Relancez l’actualisation.",
  "library.error.noChannels":
    "Aucune chaîne valide. Les données précédentes ont été conservées.",
  "library.error.incompleteImport":
    "Importation incomplète. Relancez l’importation.",
  "library.error.newerDatabase":
    "Les données locales proviennent d’une version plus récente. Mettez l’application à jour.",
  "library.error.channelUnavailable": "Cette chaîne n’est plus disponible.",
  "playlist.parse.empty": "Le fichier est vide.",
  "playlist.parse.format":
    "Format inconnu. Utilisez M3U ou un fichier TXT au format « nom,URL ».",
  "playlist.parse.encoding":
    "Encodage inconnu. Enregistrez le fichier en UTF-8 avant de l’importer.",
  "playlist.parse.tooLarge":
    "La liste dépasse {maxMiB} Mo. Scindez-la avant de l’importer.",
  "playlist.parse.lineTooLong": "Une ligne de la liste est trop longue.",
  "playlist.parse.tooManyEntries":
    "La liste dépasse 20 000 entrées. Scindez-la avant de l’importer.",
  "playlist.parse.streamInsteadOfPlaylist":
    "Ce lien pointe vers une seule chaîne. Utilisez le lien d’une liste.",
  "playlist.parse.noChannels": "La liste ne contient aucune chaîne à importer.",
  "playlist.parse.cancelled": "Importation annulée.",
  "playlist.parse.unnamedChannel": "Chaîne sans nom",
  "playlist.parse.missingUrl":
    "Adresse manquante après les informations de la chaîne",
  "playlist.parse.missingMetadata":
    "Informations de chaîne manquantes avant l’adresse",
  "playlist.parse.invalidMetadata": "Informations de chaîne invalides",
  "playlist.parse.invalidUrl": "Adresse invalide",
  "playlist.parse.unsafeUrl": "Adresse restreinte ou accès refusé",
  "playlist.parse.unsupportedUrl": "Type d’adresse non pris en charge",
  "playlist.parse.relativeUrl":
    "Adresse relative non résolue dans un fichier local",
  "playlist.parse.duplicateChannel": "Chaîne en double",
  "playlist.parse.duplicateRoute": "Flux en double",
  "url.error.invalid": "Adresse invalide.",
  "url.error.unsafe":
    "Cette adresse est restreinte. Vérifiez si le lien contient des identifiants, un port bloqué ou une adresse réservée.",
  "url.error.privateNetwork":
    "L’accès au réseau local est désactivé. Cette adresse est inaccessible.",
  "url.error.unsupported": "Seules les adresses HTTP et HTTPS sont acceptées.",
  "url.error.relative":
    "Saisissez une adresse complète commençant par http:// ou https://.",
  "source.network": "Source réseau",
  "navigation.channels": "Chaînes",
  "navigation.recent": "Récents",
  "navigation.settings": "Réglages",
  "source.manage": "Gérer les sources",
  "history.clearAll": "Effacer l’historique",
  "history.clear": "Effacer",
  "history.finishManaging": "Terminer la gestion de l’historique",
  "history.manage": "Gérer l’historique",
  "common.done": "Terminé",
  "channel.search.placeholder": "Rechercher une chaîne par nom",
  "channel.search.action": "Rechercher",
  "channel.search.clear": "Effacer la recherche",
  "filter.collapseSources": "Replier le filtre des sources",
  "filter.expandSources": "Déplier le filtre des sources",
  "filter.source": "Source",
  "filter.sourceToggle": "Source {indicator}",
  "filter.clearSource": "Effacer le filtre de source",
  "filter.chooseSource": "Choisir une source",
  "filter.allSources": "Toutes les sources",
  "library.loading": "Lecture des chaînes…",
  "library.retry": "Relire les chaînes",
  "library.noSources": "Aucune source ajoutée",
  "library.noEnabledSources": "Toutes les sources sont désactivées",
  "library.onboarding": "Commencez par une liste",
  "library.noMatches": "Aucune chaîne trouvée",
  "library.noFavorites": "Aucun favori à afficher",
  "library.noHistory": "Aucun historique pour le moment",
  "library.noAvailableChannels": "Aucune chaîne disponible",
  "library.favoriteHint":
    "Touchez l’étoile à côté d’une chaîne pour l’ajouter aux favoris",
  "library.addPlaylist": "Ajouter une liste",
  "library.importFile": "Importer un fichier",
  "library.clearSearchAndFilters": "Effacer la recherche et les filtres",
  "library.clearSearch": "Effacer les critères de recherche",
  "library.viewAll": "Voir toutes les chaînes",
  "library.loadingList": "Chargement des chaînes",
  "library.loadingMore": "Lecture des chaînes restantes…",
  "consent.collapse": "Réduire",
  "consent.details": "Explication complète ›",
  "consent.network.title": "Autoriser l’accès des sources au réseau ?",
  "consent.network.serverAccess":
    "Lors de l’importation, de la lecture ou des vérifications en ligne, le serveur reçoit votre IP et votre requête",
  "consent.network.httpRisk":
    "Le contenu HTTP non chiffré peut être lu ou modifié",
  "consent.network.mobileDataPossible":
    "Vous utilisez peut-être des données mobiles",
  "consent.network.mobileDataCost":
    "Des frais de données mobiles peuvent s’appliquer",
  "consent.network.revocable":
    "Vous pouvez désactiver cet accès dans Réglages → Réseau des sources",
  "common.decline": "Non merci",
  "common.allow": "Autoriser",
  "consent.network.disclosure":
    "L’application se connecte directement aux sources choisies. Leurs serveurs reçoivent votre adresse IP et vos requêtes. Le trafic HTTP peut être lu ou modifié. Même avec un lien HTTPS, les requêtes multimédias et les redirections peuvent ne pas être chiffrées. La résolution des noms et les redirections peuvent mener à d’autres adresses ou à des appareils du réseau local. Utilisez uniquement des sources fiables auxquelles vous avez le droit d’accéder. Cette autorisation couvre l’importation en ligne, la lecture et la vérification des adresses. Les logos nécessitent une autorisation distincte. Le retrait de l’autorisation dans les réglages arrête la lecture et les tâches réseau associées.",
  "common.confirm": "Confirmer",
  "common.cancel": "Annuler",
  "consent.logos.title": "Afficher les logos des chaînes ?",
  "consent.logos.serverAccess": "Le serveur d’images verra votre adresse IP",
  "consent.logos.mobileData": "Des données mobiles peuvent être utilisées",
  "consent.logos.disableAnytime":
    "Vous pouvez les désactiver dans les réglages",
  "consent.logos.disclosure":
    "Les logos HTTPS de la liste seront chargés. Le serveur d’images verra votre IP et des données mobiles pourront être consommées. Seuls les logos sont affichés. Si un logo manque ou ne se charge pas, l’initiale de la chaîne le remplace. Les redirections peuvent quitter HTTPS. Vous pouvez désactiver les logos dans les réglages.",
  "consent.logos.allow": "Autoriser les logos",
  "consent.background.title": "Autoriser la lecture en arrière-plan ?",
  "consent.background.continuePlayback":
    "La lecture en ligne continue si vous changez d’application ou verrouillez l’écran",
  "consent.background.powerAndData":
    "La lecture continuera de consommer de la batterie et des données",
  "consent.background.disclosure":
    "La lecture en ligne continue lorsque vous changez d’application ou verrouillez l’écran. Les commandes multimédias du système s’affichent. La lecture consomme de la batterie et des données.",
  "consent.background.allow": "Autoriser la lecture en arrière-plan",
  "consent.background.later": "Plus tard",
  "onboarding.headline": "Lisez vos propres listes.",
  "onboarding.description":
    "L’application ne fournit pas de sources. Ajoutez un lien fiable ou un fichier M3U/TXT que vous avez le droit d’utiliser.",
  "onboarding.addLink": "Ajouter un lien de liste",
  "player.stop": "Arrêter la lecture",
  "onboarding.tagline": "Gardez les chaînes que vous souhaitez regarder",
  "library.reopen": "Rouvrir les données locales",
  "library.openFailed":
    "Impossible d’ouvrir les données locales. Elles sont toujours sur l’appareil.",
  "consent.network.finishRevocation":
    "Terminez d’abord le retrait de l’autorisation réseau dans les réglages",
  "consent.network.saveFailed":
    "Impossible d’enregistrer l’autorisation réseau. Réessayez.",
  "consent.network.offline":
    "Aucun réseau disponible. Connectez-vous et réessayez.",
  "consent.network.mobileDataTitle": "Utiliser les données mobiles ?",
  "consent.network.mobileDataDescription":
    "Le téléchargement de listes et la lecture en direct consomment des données. Si vous continuez, cette question ne sera plus posée avant votre prochaine connexion Wi-Fi.",
  "common.continue": "Continuer",
  "settings.error.enableLogos":
    "Impossible d’enregistrer l’activation des logos. Réessayez.",
  "settings.error.disableLogos":
    "Impossible d’enregistrer la désactivation des logos. Réessayez.",
  "settings.error.save": "Les réglages n’ont pas été enregistrés. Réessayez.",
  "settings.error.backgroundPlayback":
    "Le réglage de lecture en arrière-plan n’a pas été enregistré. Réessayez.",
  "favorite.countDelayed":
    "Ajouté aux favoris. Le total sera mis à jour plus tard.",
  "favorite.saveFailed": "Les favoris n’ont pas été enregistrés. Réessayez.",
  "history.clearTitle": "Effacer l’historique ?",
  "history.clearDescription":
    "Seul l’historique sera effacé. Les chaînes et favoris seront conservés.",
  "playlist.check.saveFailed":
    "Résultats du test non enregistrés. Les chaînes sont intactes.",
  "history.recordFailed": "Cette lecture n’a pas été ajoutée à l’historique",
  "library.loadMoreFailed":
    "Impossible de lire les autres chaînes. Les chaînes affichées restent disponibles.",
  "library.loadFailed":
    "Échec de la lecture. Les données restent sur l’appareil.",
  "source.deleteTitle": "Supprimer « {sourceName} » ?",
  "source.deleteDescription":
    "Cette source et ses entrées ({count}) seront supprimées. Les chaînes absentes des autres sources seront aussi retirées des favoris et de l’historique. Cette action est irréversible dans l’application. Le fichier d’origine sera conservé.",
  "source.deletedPlaybackStopped": "Source supprimée. Lecture arrêtée.",
  "source.deleteFailed": "La suppression a échoué. Réessayez.",
  "source.disabledPlaybackStopped": "Source désactivée. Lecture arrêtée.",
  "source.enableFailed": "Impossible d’activer la source. Réessayez.",
  "source.disabledNamed": "Source désactivée · {sourceName}",
  "source.enable": "Activer la source",
  "source.enabling": "Activation…",
  "source.disabledFavoritesFailed": "Certains favoris n’ont pas pu être chargés. Réessayez.",
  "source.disableFailed": "Impossible de désactiver la source. Réessayez.",
  "consent.network.revokeTitle": "Retirer l’autorisation réseau ?",
  "consent.network.revokeDescription":
    "La lecture s’arrêtera et l’importation sera annulée. Les risques seront rappelés avant le prochain accès au réseau.",
  "consent.network.revoke": "Retirer",
  "consent.network.revoked": "Autorisation retirée. Lecture arrêtée.",
  "consent.network.revokeFailed":
    "Le retrait de l’autorisation n’a pas été enregistré. Réessayez.",
  "settings.data.clearTitle": "Effacer toutes les données ?",
  "settings.data.clearDescription":
    "Les listes, favoris, réglages et l’historique seront effacés. Ils ne pourront pas être récupérés dans l’application. Les fichiers d’origine seront conservés.",
  "settings.data.clear": "Effacer",
  "settings.data.clearFailed": "Impossible d’effacer les données. Réessayez.",
  "channel.unavailable": "Chaîne indisponible",
  "channel.loadFailed": "Impossible de lire la chaîne. Réessayez.",
  "playlist.keepEditing": "Continuer à modifier",
  "playlist.backToDiscard":
    "Appuyez à nouveau sur Retour pour abandonner les modifications non enregistrées.",
  "playlist.import.duplicate":
    "« {sourceName} » utilise déjà cette adresse. Changez l’adresse ou modifiez la source existante.",
  "playlist.import.discardTitle": "Abandonner cette importation ?",
  "playlist.import.discardDescription":
    "La saisie et l’aperçu non enregistrés seront perdus. Les chaînes existantes seront conservées.",
  "playlist.import.discard": "Abandonner",
  "playlist.import.selectFileFirst": "Choisissez d’abord un fichier",
  "playlist.import.parseFailed":
    "Impossible d’analyser la liste. Vérifiez son contenu et réessayez.",
  "playlist.import.savedReopen": "Enregistré. Rouvrez la chaîne.",
  "playlist.import.saveFailed":
    "Échec de l’enregistrement. Les données précédentes sont intactes.",
  "playlist.import.sourceBusy":
    "La source est en cours d’actualisation ou a été supprimée. Réessayez plus tard.",
  "playlist.check.incomplete": "Test incomplet. Vous pouvez le relancer.",
  "player.channels.title": "Liste des chaînes",
  "player.channels.close": "Fermer la liste des chaînes",
  "player.channels.dismissHint": "Fermer l’aide au choix de chaîne",
  "player.channels.loading": "Chargement des chaînes",
  "player.channels.adjustFilters": " ou de modifier les filtres",
  "player.channels.noMatches":
    "Aucune chaîne trouvée. Essayez d’effacer la recherche{filterHint}.",
  "player.channels.noHistory": "Aucune chaîne récente",
  "player.channels.noFavorites": "Aucune chaîne favorite disponible",
  "player.audioPlaying": "Écoute audio",
  "player.showControlsHint":
    "{channelName}, touchez pour afficher les commandes",
  "player.hideControls": "Masquer les commandes",
  "player.showControls": "Afficher les commandes",
  "player.expand": "Agrandir le lecteur, {channelName}",
  "player.landscape": "Plein écran en paysage",
  "player.returnToChannels": "Revenir aux chaînes",
  "player.returnToMiniPlayer":
    "Revenir aux chaînes et poursuivre dans le mini-lecteur",
  "player.close": "Fermer le lecteur",
  "player.listenLocked": "Écouter écran verrouillé",
  "player.orientationFailed":
    "Impossible de faire pivoter l’écran. Poursuivez la lecture ou quittez le plein écran.",
  "player.exitFullscreen": "Quitter le plein écran",
  "player.exitLandscape": "Quitter le mode paysage",
  "app.shortName": "Jingkan",
  "player.background.title": "Continuer l’écoute écran verrouillé",
  "player.background.description":
    "Activez la lecture en arrière-plan pour continuer à écouter en changeant d’application ou en verrouillant l’écran, avec les commandes du système. La lecture consommera de la batterie et des données. La vidéo peut continuer à être téléchargée même en mode audio.",
  "player.background.foregroundOnly": "Écouter uniquement au premier plan",
  "player.background.enable": "Activer la lecture en arrière-plan",
  "player.routes.select": "Choisir un flux",
  "player.routes.countPrefix": "Total : ",
  "player.routes.countSuffix": " flux",
  "player.routes.close": "Fermer la sélection de flux",
  "player.routes.currentSuffix": ", source actuelle",
  "player.routes.entryLabel":
    "Flux {position}{qualitySuffix}{sourceSuffix}{currentSuffix}",
  "player.routes.routesSuffix": " flux",
  "player.routes.lastCheck": "Dernière fois",
  "player.routes.failedHint": "Test échoué. Touchez pour réessayer.",
  "player.brightness": "Luminosité",
  "player.volume": "Volume",
  "player.routePrefix": "Flux : ",
  "player.watchingLive": "Lecture en direct",
  "player.liveNoReplay": "En direct, sans retour en arrière",
  "player.live": "Direct",
  "player.goLive": "Revenir au direct",
  "player.replayProgress": "Progression du différé",
  "player.progress": "Progression de la lecture",
  "player.seekForward": "Avancer de {count} secondes",
  "player.seekBackward": "Reculer de {count} secondes",
  "player.status.paused": "En pause",
  "player.status.checkingNetwork": "Vérification du réseau",
  "player.status.connecting": "Connexion en cours",
  "player.status.playing": "Lecture en cours",
  "player.status.buffering": "Mise en mémoire tampon",
  "player.status.mobileData": "Données mobiles en cours d’utilisation",
  "player.status.mobileDataReset":
    "Aucun rappel avant la prochaine connexion Wi-Fi",
  "player.status.permissionRequired": "Accès réseau non autorisé",
  "player.status.allowInSettings":
    "Autorisez l’accès dans les réglages pour lancer la lecture",
  "player.status.offline": "Hors connexion",
  "player.status.waitingForNetwork": "Reconnexion dès le retour du réseau",
  "player.status.timeout": "Délai de connexion dépassé. Vous pouvez réessayer.",
  "player.status.routeUnavailable": "Ce flux est indisponible",
  "player.status.liveEnded": "Le direct est terminé",
  "player.status.loadingSlowly": "Le chargement prend plus de temps que prévu",
  "player.status.loading": "Chargement",
  "player.mobileDataQuestion":
    "La lecture utilisera les données mobiles. Continuer ?",
  "player.useMobileData": "Lire avec les données mobiles",
  "player.dismissDataReminder": "Ne plus demander",
  "player.dismissDataReminderHint":
    "Ne plus demander (modifiable dans les réglages)",
  "player.networkSlow": "Connexion lente. Chargement…",
  "player.connectingRoute": "Connexion à la source {position}/{total}",
  "player.pause": "Mettre en pause",
  "player.retry": "Réessayer",
  "player.pausedInBackground": "Lecture suspendue en arrière-plan",
  "player.interrupted": "Lecture interrompue",
  "player.switchRoute": "Changer de flux",
  "player.switchRouteHint":
    "Flux : {sourceName}. Total : {count}. Touchez pour changer.",
  "player.showRouteHint":
    "Flux : {sourceName}. Touchez pour voir l’adresse.",
  "player.unfavorite": "Retirer la chaîne actuelle des favoris",
  "player.favorite": "Ajouter la chaîne actuelle aux favoris",
  "player.pictureInPicture": "Image dans l’image",
  "player.enterPictureInPicture": "Activer l’image dans l’image",
  "player.pictureInPictureFailed": "Impossible d’activer l’image dans l’image",
  "player.pictureInPictureHelp":
    "Autorisez l’image dans l’image pour Jingkan dans le système et réessayez après le début de la vidéo. Si vous avez rouvert l’application après l’avoir quittée avec Retour, fermez-la depuis les applications récentes puis réessayez.",
  "player.unmute": "Rétablir le son",
  "player.mute": "Couper le son",
  "player.watchVideo": "Regarder la vidéo",
  "player.listenAudio": "Écouter l’audio",
  "common.unknown": "Inconnu",
  "about.version": "Version {version}",
  "about.player": "À propos du lecteur",
  "about.introduction":
    "Jingkan TV lit les listes que vous ajoutez. L’application ne fournit aucune source. Importez uniquement des listes fiables que vous avez le droit d’utiliser.",
  "about.playlistSupport":
    "Importez un lien ou un fichier M3U/TXT. Si une chaîne possède plusieurs adresses, choisissez-en une dans le sélecteur de flux. En cas de délai dépassé ou de certains problèmes réseau ou multimédia, d’autres flux seront essayés. La lecture dépend de la source, du réseau et de l’appareil.",
  "about.privacy": "Confidentialité et données",
  "about.localStorage":
    "Aucun compte requis. Les sources, adresses complètes (pouvant contenir des jetons d’accès), chaînes, favoris, réglages et l’historique sont stockés sur l’appareil. L’historique conserve au maximum 100 chaînes.",
  "about.externalRequests":
    "La lecture, l’importation et les vérifications contactent les serveurs concernés. Les logos utilisent aussi des services externes qui peuvent recevoir votre IP et vos requêtes.",
  "about.deletion":
    "Gérez l’historique dans Récents ou effacez les données locales dans Réglages. Les fichiers de listes d’origine et les sauvegardes exportées sont conservés.",
  "about.backups":
    "La sauvegarde JSON contient les sources, chaînes, favoris et certains réglages. L’historique et les autorisations réseau et logos en sont exclus. Elle n’est pas chiffrée et peut contenir des adresses complètes et des jetons d’accès. Conservez-la en lieu sûr. L’exportation est disponible uniquement sur Android.",
  "about.backgroundPlayback": "Lecture en arrière-plan",
  "about.backgroundDescription":
    "La lecture en arrière-plan est activée par défaut. Elle peut continuer lorsque vous changez d’application ou verrouillez l’écran, avec les commandes du système. Elle consomme de la batterie et des données et dépend des restrictions système.",
  "about.network": "Accès au réseau",
  "about.logosDescription":
    "Les logos sont désactivés par défaut et nécessitent une autorisation distincte. Seules les adresses HTTPS sont acceptées, mais les redirections peuvent ne pas être chiffrées. Si un logo manque ou ne se charge pas, l’initiale de la chaîne s’affiche.",
  "about.openSource": "Composants libres",
  "about.licenses":
    "Utilise Expo, React Native, Expo Video, SQLite et d’autres composants libres. Les licences figurent dans THIRD_PARTY_NOTICES.txt du paquet.",
  "about.title": "À propos de Jingkan TV",
  "backup.failed": "L’opération de sauvegarde a échoué. Réessayez.",
  "backup.exportTitle": "Exporter une sauvegarde de cet appareil ?",
  "backup.exportDescription":
    "La sauvegarde contient les sources, chaînes, favoris et certains réglages. L’historique et les autorisations réseau et logos en sont exclus. Le fichier n’est pas chiffré et peut contenir des adresses complètes et des jetons d’accès. Conservez-le en lieu sûr.",
  "backup.chooseDirectory": "Choisir le dossier de destination",
  "backup.saved": "Sauvegarde enregistrée",
  "backup.fileError": "Fichier inaccessible ou supérieur à 32 Mo",
  "backup.restoreTitle": "Remplacer les données locales par cette sauvegarde ?",
  "backup.restoreDescription":
    "Sources à restaurer : {sourceCount}. Favoris : {favoriteCount}. Les sources, chaînes, favoris et réglages actuels seront remplacés. L’historique actuel sera effacé, car il est absent de la sauvegarde. Les accès au réseau et aux logos devront être autorisés à nouveau.",
  "backup.exportFirst":
    " Exportez d’abord une sauvegarde de cet appareil par précaution.",
  "backup.replace": "Remplacer et restaurer",
  "backup.restored":
    "Sauvegarde restaurée. L’autorisation réseau a été réinitialisée.",
  "backup.title": "Sauvegarde",
  "backup.processing": "Traitement de la sauvegarde…",
  "backup.export": "Exporter",
  "backup.exportAction": "Exporter la sauvegarde",
  "backup.restore": "Restaurer",
  "backup.restoreAction": "Restaurer une sauvegarde",
  "source.title": "Sources des chaînes",
  "source.otherConfigurations": "Autres configurations ({count})",
  "settings.diagnostics.title": "Journaux de diagnostic",
  "settings.diagnostics.description":
    "Les journaux sont conservés sur l’appareil. Après un arrêt inattendu, rouvrez l’application pour les exporter.",
  "settings.diagnostics.failed":
    "Échec de l’opération sur les journaux. Réessayez.",
  "settings.diagnostics.export": "Exporter le rapport de diagnostic",
  "settings.diagnostics.clear": "Effacer les journaux",
  "settings.diagnostics.clearTitle": "Effacer les journaux de diagnostic ?",
  "source.count": "{count} sources",
  "settings.network.privacy": "Réseau et confidentialité",
  "settings.network.playback": "Lecture et réseau",
  "settings.network.sourceAccess": "Accès réseau des sources",
  "settings.network.revocationUnsaved": "Retrait non enregistré",
  "settings.network.allowed": "activé",
  "settings.network.denied": "désactivé",
  "settings.network.revocationWarning":
    "Le retrait n’a pas été enregistré. L’autorisation peut rester active.",
  "settings.network.consentHint":
    "Activez pour lire et accepter les conditions d’accès réseau. Désactivez pour retirer l’autorisation.",
  "settings.network.disableUnsaved": "Désactivation du réseau non enregistrée",
  "settings.network.retryRevocation": "Réessayer le retrait",
  "settings.network.allowPrivate": "Autoriser les adresses réseau locales",
  "settings.network.accessTitle": "Réseau des sources",
  "settings.network.accessSummary": "Réseau {remote} · LAN {local}",
  "settings.network.sourceHint":
    "Télécharger des listes, vérifier les liens et regarder les chaînes.",
  "settings.network.sourceOnHint":
    "La désactivation arrête la lecture et les téléchargements. Vos chaînes restent enregistrées.",
  "settings.network.allowPrivateHint":
    "Accéder aux listes et aux chaînes de votre routeur ou serveur domestique.",
  "settings.network.privateNeedsNetwork":
    "Pour télécharger ou regarder les chaînes, activez aussi « Accès réseau des sources ».",
  "consent.local.title": "Autoriser les adresses du réseau local ?",
  "consent.local.trust": "Cette source utilise une adresse locale. Continuez uniquement si vous lui faites confiance.",
  "consent.local.scope": "Ce choix vaut pour toutes les sources. Vous pouvez le désactiver dans Réglages → Réseau des sources.",
  "consent.local.allow": "Autoriser et continuer",
  "settings.network.logos": "Logos des chaînes",
  "settings.network.requiresPermission":
    "Autorisez d’abord l’accès réseau des sources",
  "settings.network.showLogos": "Afficher les logos des chaînes",
  "settings.network.logosUnsaved": "Désactivation des logos non enregistrée",
  "settings.network.retryPending": "À réessayer",
  "settings.network.retrySave": "Réessayer l’enregistrement",
  "settings.network.retryLogos": "Réessayer la désactivation des logos",
  "settings.network.mobileDataReminder": "Alerte de données mobiles",
  "settings.network.backgroundHint":
    "La lecture continue en changeant d’application ou en verrouillant l’écran et consomme des données.",
  "settings.network.miniPlayer": "Mini-lecteur",
  "settings.network.miniPlayerHint":
    "La lecture continue dans le mini-lecteur au retour à la liste. L’image dans l’image du système s’active depuis le lecteur.",
  "settings.network.miniPlayerPlayback": "Lecture dans le mini-lecteur",
  "settings.data.section": "Données et application",
  "settings.data.title": "Gestion des données",
  "playlist.edit.channels": "Gestion des chaînes",
  "playlist.edit.options": "Options de la source",
  "playlist.edit.backToChannels": "Revenir à la gestion des chaînes",
  "playlist.edit.bulkSelect": "Sélection multiple",
  "playlist.edit.deleteSource": "Supprimer la source",
  "playlist.edit.unsaved": "Non enregistré",
  "common.stop": "Arrêter",
  "playlist.check.available": "Disponible",
  "playlist.check.unavailable": "Indisponible",
  "playlist.check.temporarilyUnavailable": "Temporairement indisponible",
  "playlist.check.unknown": "Non vérifié",
  "playlist.check.updateAndCheck": "Actualiser et vérifier",
  "playlist.check.checkAvailability": "Vérifier la disponibilité",
  "playlist.check.progressHint":
    "La progression et les résultats apparaîtront dans la gestion des chaînes",
  "playlist.check.saveProgress":
    "La liste actuelle, la sélection des chaînes et les résultats déjà obtenus seront enregistrés.",
  "playlist.check.stoppedProgress":
    "Vérification arrêtée. Flux vérifiés : {completed}/{count}.",
  "playlist.check.stopped": "Vérification arrêtée",
  "playlist.check.hideAllWarning":
    "L’enregistrement masquera toutes les chaînes de cette source.",
  "favorite.updatedCountDelayed":
    "Favoris mis à jour. Le total sera actualisé plus tard.",
  "playlist.check.stop": "Arrêter la vérification",
  "playlist.check.resume": "Poursuivre la vérification",
  "playlist.check.stopAndSave": "Arrêter et enregistrer",
  "playlist.check.stopAndSaveTitle":
    "Arrêter la vérification et enregistrer la liste ?",
  "playlist.check.stopAndSaveDescription":
    "Toutes les chaînes et les résultats déjà obtenus seront conservés.",
  "playlist.check.updating": "Actualisation de la source…",
  "playlist.check.updateFailed":
    "Impossible d’actualiser la source. Réessayez.",
  "playlist.check.completed": "Vérification des chaînes terminée",
  "playlist.check.reading": "Lecture de la liste…",
  "playlist.check.readNewLinkHint":
    "Touchez « Actualiser et vérifier » au bas de la gestion des chaînes pour lire le nouveau lien",
  "playlist.check.readFailed": "Impossible de lire la liste. Réessayez.",
  "playlist.check.checkFailed":
    "Vérification des chaînes inachevée. Réessayez.",
  "playlist.edit.discardChanges":
    "Abandonner les modifications non enregistrées de cette page.",
  "playlist.edit.visibleCount": "Chaînes affichées : {visible}/{count}",
  "source.enableNamed": "Activer la source {sourceName}",
  "playlist.edit.selectResults": "Sélectionner les résultats actuels",
  "playlist.edit.deselectResults": "Désélectionner les résultats actuels",
  "playlist.edit.clearResults": "Annuler la sélection des résultats",
  "source.disabledCount": "Désactivée · Chaînes : {count}",
  "settings.data.clearAll": "Effacer toutes les données",
  "playlist.edit.title": "Modifier la source",
  "playlist.edit.name": "Nom",
  "playlist.edit.sourceName": "Nom de la source",
  "playlist.edit.file": "Fichier",
  "playlist.edit.link": "Lien",
  "playlist.edit.replaceNamedFile":
    "Changer de fichier. Fichier actuel : {fileName}",
  "playlist.edit.replace": "Changer",
  "playlist.edit.url": "Lien de la liste",
  "playlist.edit.saving": "Enregistrement…",
  "playlist.edit.reading": "Lecture…",
  "common.save": "Enregistrer",
  "playlist.edit.writing":
    "Écriture sur l’appareil. Vous pourrez revenir en arrière une fois l’opération terminée.",
  "playlist.import.insecureChannelsSuffix": " chaînes non chiffrées (HTTP)",
  "playlist.import.skippedSuffix": " entrées ignorées",
  "playlist.import.collapse": "Réduire",
  "playlist.import.back": "Revenir à la modification",
  "playlist.import.import": "Importer",
  "playlist.import.importCount": "Importer {count} chaînes",
  "playlist.import.channelCount": "{count} chaînes",
  "playlist.import.unreachableCount":
    "{count} adresses sont temporairement inaccessibles",
  "playlist.check.testStopped": "Test arrêté",
  "source.refreshIncomplete":
    "La dernière actualisation a échoué. Les chaînes précédentes ont été conservées.",
  "playlist.check.checkingChannel": "Vérification de {channelName}",
  "playlist.check.preparing": "Préparation de la vérification…",
  "playlist.check.progress": "Vérification : {completed}/{total}",
  "playlist.check.stopTest": "Arrêter le test",
  "playlist.check.stopNamedTest": "Arrêter le test de {sourceName}",
  "playlist.check.check": "Vérifier",
  "playlist.check.retry": "Vérifier à nouveau",
  "common.edit": "Modifier",
  "source.editNamed": "Modifier {sourceName}",
  "source.deleteNamed": "Supprimer {sourceName}",
  "source.disableAction": "Désactiver",
  "source.enableAction": "Activer",
  "source.saving": "Enregistrement",
  "source.updated": "Mise à jour : {date}",
  "source.refresh": "Actualiser la liste",
  "playlist.import.choosePlaylistFile": "Choisir un fichier de liste",
  "playlist.import.chooseFile": "Choisir un fichier",
  "playlist.import.replaceFileHint": "Touchez pour changer",
  "playlist.import.optionalName": "Nom (facultatif)",
  "playlist.import.preview": "Aperçu",
  "playlist.import.add": "Ajouter",
  "playlist.import.addSource": "Ajouter une source",
  "playlist.import.noSources": "Aucune source pour le moment",
  "playlist.check.resultSaveFailed":
    "Résultats non enregistrés. Vous pouvez relancer le test.",
  "playlist.edit.readStopped":
    "Lecture arrêtée. Vos modifications sont conservées et vous pouvez réessayer de les enregistrer.",
  "playlist.edit.discardTitle": "Abandonner les modifications ?",
  "playlist.edit.discardDescription":
    "La saisie non enregistrée sera perdue et la lecture en cours s’arrêtera.",
  "playlist.edit.discard": "Abandonner les modifications",
  "playlist.edit.missingName": "Saisissez un nom",
  "playlist.edit.missingUrl": "Saisissez un lien",
  "playlist.edit.updatedNameFailed":
    "Liste actualisée, mais le nom n’a pas été enregistré. Réessayez.",
  "playlist.edit.nameSaveFailed": "Nom non enregistré. Réessayez.",
  "playlist.edit.updateFailed":
    "Échec de l’actualisation. Les chaînes précédentes sont intactes.",
  "playlist.edit.updateError":
    "Échec de l’actualisation. Les chaînes sont intactes. Motif : {reason}",
  "playlist.edit.updatedCheckFailed":
    "Liste actualisée. Vérification inachevée. Réessayez.",
  "playlist.edit.updatedReopen":
    "Liste actualisée. Rouvrez la chaîne actuelle.",
  "playlist.edit.sourceChanged":
    "La source a changé. Vérification arrêtée. Réessayez.",
  "playlist.edit.stale":
    "Source actualisée. Rouvrez l’éditeur avant d’enregistrer.",
  "playlist.edit.savedReopen": "Source enregistrée. Rouvrez la chaîne.",
  "playlist.edit.updating": "Actualisation de la liste…",
  "playlist.edit.savingPlaylist": "Enregistrement de la liste…",
  "playlist.edit.stopping": "Arrêt en cours…",
  "playlist.selection.title": "Affichage des chaînes",
  "playlist.selection.selectedCount":
    "Chaînes sélectionnées : {selected}/{count}",
  "playlist.selection.all": "Tout sélectionner",
  "playlist.selection.none": "Tout désélectionner",
  "playlist.selection.selectMatches": "Sélectionner les résultats de recherche",
  "playlist.selection.deselectMatches":
    "Désélectionner les résultats de recherche",
  "playlist.selection.description":
    "Les chaînes cochées figurent dans la liste de lecture. Les décocher conserve les favoris et l’historique.",
  "playlist.selection.loadFailed": "Impossible de lire les chaînes. Réessayez.",
  "playlist.selection.empty":
    "Cette source ne propose aucune chaîne à sélectionner",
  "playlist.selection.noMatches": "Aucune chaîne correspondante",
  "playlist.selection.toggleHint":
    "Afficher ou masquer cette chaîne dans la liste",
  "playlist.selection.savedChannels": "Les chaînes enregistrées sont affichées",
  "playlist.selection.savedChannelsAndNew":
    "Les chaînes enregistrées sont affichées. Si vous remplacez la liste, les nouvelles chaînes seront visibles par défaut.",
  "playlist.selection.newChannels":
    "Après remplacement de la liste, les nouvelles chaînes seront visibles par défaut.",
  "playlist.selection.discardDescription":
    "Les modifications et la sélection de chaînes non enregistrées seront perdues. La lecture en cours s’arrêtera.",
  "playlist.selection.saveFailed":
    "La liste n’a pas été enregistrée. Vos modifications restent sur cette page. Touchez « Enregistrer » pour réessayer.",
  "filter.unmarked": "Non renseigné",
  "category.ungrouped": "Sans groupe",
  "category.animation": "Animation",
  "category.auto": "Automobile",
  "category.business": "Économie",
  "category.classic": "Classiques",
  "category.comedy": "Comédie",
  "category.cooking": "Cuisine",
  "category.culture": "Culture",
  "category.documentary": "Documentaires",
  "category.education": "Éducation",
  "category.entertainment": "Divertissement",
  "category.family": "Famille",
  "category.general": "Généralistes",
  "category.interactive": "Interactif",
  "category.kids": "Jeunesse",
  "category.legislative": "Parlement",
  "category.lifestyle": "Art de vivre",
  "category.movies": "Cinéma",
  "category.music": "Musique",
  "category.news": "Actualités",
  "category.outdoor": "Plein air",
  "category.public": "Chaînes publiques",
  "category.relax": "Loisirs",
  "category.religious": "Religion",
  "category.science": "Sciences",
  "category.series": "Séries",
  "category.shop": "Téléachat",
  "category.sports": "Sports",
  "category.travel": "Voyages",
  "category.weather": "Météo",
  "channel.geoBlocked": "Restriction géographique",
  "channel.partTime": "Diffusion non continue",
  "quality.low": "Basse définition",
  "quality.sd": "Définition standard",
  "quality.hd": "Haute définition",
  "quality.uhd": "Ultra haute définition",
  "quality.unknown": "Qualité inconnue",
  "date.today": "Aujourd’hui",
  "date.yesterday": "Hier",
  "date.daysAgo": "Il y a {count} jours",
  "settings.appearance.language": "Langue de l’interface",
  "settings.appearance.theme": "Thème de l’interface",
  "settings.appearance.title": "Apparence et langue",
  "settings.appearance.light": "Clair",
  "settings.appearance.dark": "Sombre",
  "settings.appearance.themeSaveFailed":
    "Le thème n’a pas été enregistré. Réessayez.",
  "settings.appearance.system": "Suivre le système",
  "settings.appearance.languageSaveFailed":
    "La langue n’a pas été enregistrée. Réessayez.",
  "player.routes.count": "{count} flux",
  "playlist.import.skippedCount": "{count} entrées ignorées",
  "playlist.import.insecureChannelCount":
    "{count} chaînes utilisent HTTP sans chiffrement",
  "playlist.import.insecureRouteCount":
    "{count} flux utilisent HTTP sans chiffrement",
  "common.labelValue": "{label} : {value}",
  "player.routes.numbered": "Flux {position}",
  "player.routes.failedAt":
    "La vérification a échoué ({time}). Touchez pour réessayer.",
  "common.listSeparator": ", ",
  "common.clauseSeparator": ", ",
} satisfies Record<MessageKey, string>;

export const frOne = {
  "sleep.activeUntil": "{count} min restante · Arrêt à {time}",
  "player.seekForward": "Avancer de {count} seconde",
  "player.seekBackward": "Reculer de {count} seconde",
  "source.count": "{count} source",
  "playlist.import.importCount": "Importer {count} chaîne",
  "playlist.import.channelCount": "{count} chaîne",
  "playlist.import.unreachableCount":
    "{count} adresse est temporairement inaccessible",
  "date.daysAgo": "Il y a {count} jour",
  "playlist.import.skippedCount": "{count} entrée ignorée",
  "playlist.import.insecureChannelCount":
    "{count} chaîne utilise HTTP sans chiffrement",
  "playlist.import.insecureRouteCount":
    "{count} flux utilise HTTP sans chiffrement",
} satisfies Partial<Record<MessageKey, string>>;
