import type { MessageKey } from "./zhHans";

export const es = {
  "source.disabledSelection": "Desactivada · Selección {visible} / {count}",
  "source.hidePlaying": "Ocultar el canal actual puede interrumpir la reproducción.",
  "source.updatedPlaylist": "Lista actualizada",
  "source.keptSelection": "Selección de canales conservada",
  "source.playlistDelta": "Canales nuevos {added} · Eliminados {removed}",
  "source.sameChannels": "No se añadieron ni eliminaron canales",
  "source.viewAdded": "Ver nuevos",
  "source.addedOnly": "Solo canales nuevos",
  "source.saveBeforeRefresh": "Guarda la selección antes de actualizar la lista",
  "source.removed": "Ya no está en la lista",
  "source.playbackStopped": "No hay otra señal disponible. Reproducción detenida.",
  "source.playbackSwitched": "Se cambió a otra señal",
  "settings.playback": "Reproducción",
  "settings.network": "Red",
  "settings.logoPaused": "En pausa hasta permitir el acceso a la red",
  "settings.miniNext": "La reproducción se detendrá la próxima vez que salgas del reproductor",
  "settings.backupHint": "La copia incluye fuentes, canales, favoritos, tema, idioma y preferencias de reproducción. Al restaurarla se borra el historial y se restablecen los permisos de red y logotipos.",
  "about.details": "Información de la aplicación",
  "source.selectionSaved": "Selección guardada",
  "source.added": "Fuente añadida",
  "source.deleted": "Fuente eliminada",
  "source.inactive": "Desactivada",
  "source.importStopped": "Lectura detenida. Se han conservado los datos introducidos.",
  "source.refreshStopped": "Actualización detenida. La lista no ha cambiado.",
  "source.confirmHideAll": "Se ocultarán todos los canales de esta fuente. Selecciónalos de nuevo para recuperar tus favoritos.",
  "source.subscription": "Suscripción",
  "source.local": "Local",
  "source.shown": "Visibles {visible} / {count}",
  "source.availability": "Disponibilidad de transmisiones",
  "source.linkResults": "Resultados del nuevo enlace",
  "source.checkedPending": "Verificado, sin guardar",
  "source.replaceHint": "La suscripción solo se sustituirá si se carga la nueva lista.",
  "source.saveLink": "Guardar enlace",
  "source.saved": "Fuente guardada",
  "source.settings": "Ajustes de la fuente",
  "source.basic": "Información básica",
  "source.channels": "Canales y transmisiones",
  "source.validate": "Validar enlace y comprobar transmisiones",
  "source.noPlayable": "No hay transmisiones disponibles. Revisa el enlace o la red. La fuente original no ha cambiado.",
  "source.replaceTitle": "¿Guardar el nuevo enlace?",
  "source.replaceBody": "Se sustituirán el enlace y la lista y se guardarán los resultados y los canales seleccionados.",
  "source.refreshHint": "La actualización conserva tu selección sin comprobar las transmisiones.",
  "source.stopWarning": "Desactivar la fuente puede detener la reproducción.",
  "source.saveTogether": "Guarda todos los cambios en los ajustes de la fuente.",
  "update.packageSize": "{size} MiB",
  "update.error.delta": "No se pudo completar la actualización incremental. Descarga el paquete completo para continuar.",
  "update.downloadFull": "Descargar paquete completo",
  "sleep.started": "Temporizador iniciado.",
  "sleep.extended": "Se añadieron 30 minutos.",
  "sleep.cancelled": "Temporizador cancelado. La reproducción continuará.",
  "sleep.remaining": "{count} min restantes",
  "sleep.save": "Guardar duración",
  "sleep.update": "Actualizar temporizador",
  "sleep.stopTime": "La reproducción se detendrá a las",
  "sleep.duration": "Duración preferida",
  "sleep.reminder": "Aviso 1 minuto antes de detener la reproducción",
  "sleep.idleHint": "Vuelve durante la reproducción para iniciar el temporizador",
  "sleep.saveFailed": "No se pudo guardar la duración. Inténtalo de nuevo.",
  "sleep.close": "Cerrar panel",
  "sleep.title": "Temporizador de apagado",
  "sleep.off": "Desactivado",
  "sleep.minutes": "{count} min",
  "sleep.custom": "Personalizar",
  "sleep.hoursField": "Horas",
  "sleep.minutesField": "Minutos",
  "sleep.customHint": "Introduce entre 1 minuto y 8 horas, con 0–59 en el campo de minutos.",
  "sleep.preview": "Parada prevista a las {time}",
  "sleep.activeUntil": "Quedan {count} min · Se detendrá a las {time}",
  "sleep.start": "Iniciar temporizador",
  "sleep.cancel": "Cancelar temporizador",
  "sleep.warning": "La reproducción se detendrá en 1 minuto.",
  "sleep.extend": "Añadir 30 minutos",
  "sleep.stopped": "El temporizador terminó. Se detuvo la reproducción.",
  "tvInstall.title": "Instalar en el televisor",
  "tvInstall.endpoint": "IP y puerto del televisor",
  "tvInstall.placeholder": "IP de la TV",
  "tvInstall.release": "Jingkan para TV {version} · {size}",
  "tvInstall.choose": "Elegir un APK",
  "tvInstall.change": "Cambiar de APK",
  "tvInstall.source": "Origen del APK",
  "tvInstall.preload": "Descargar la versión para TV",
  "tvInstall.pickApk": "Elegir un APK local",
  "tvInstall.localFile": "Elige un archivo APK de tu teléfono",
  "tvInstall.localHint":
    "Solo se admite el APK completo de Jingkan para TV con la misma firma que Jingkan. Puedes guardarlo antes de conectar el televisor.",
  "tvInstall.saved": "Guardado en el teléfono · {version} · {size}",
  "tvInstall.clearSaved": "Eliminar copia local",
  "tvInstall.reading": "Leyendo el APK…",
  "tvInstall.saving": "Guardando el APK…",
  "tvInstall.offline":
    "La versión en línea no está disponible. Puedes usar un APK local.",
  "tvInstall.network":
    "Conecta tu teléfono y tu televisor a la misma red doméstica de confianza.",
  "tvInstall.setup":
    "Activa la depuración ADB en el televisor. En un Xiaomi, busca la opción en «Ajustes → Cuenta y seguridad».",
  "tvInstall.find": "Buscar dispositivos cercanos",
  "tvInstall.finding": "Buscando",
  "tvInstall.nearby": "Cerca",
  "tvInstall.searching": "Buscando televisores en esta red…",
  "tvInstall.searchEmpty":
    "No se encontraron dispositivos. Activa la recepción de contenido en el televisor o introduce su IP manualmente.",
  "tvInstall.searchFailed":
    "La búsqueda ha fallado. Comprueba los permisos de acceso a la red local o introduce la IP manualmente.",
  "tvInstall.address": "Dirección IP del televisor",
  "tvInstall.port": "Puerto ADB",
  "tvInstall.portHint":
    "El puerto predeterminado es 5555. Aún no se admite la depuración inalámbrica con código de vinculación.",
  "tvInstall.confirmTitle": "¿Instalar Jingkan para TV {version}?",
  "tvInstall.confirmBodyLocal":
    "Se enviará el APK local verificado a {address}. Autoriza esta solicitud de depuración en el televisor.",
  "tvInstall.confirm": "Confirmar instalación",
  "tvInstall.loading": "Consultando la versión para TV…",
  "tvInstall.downloading": "Descargando la versión para TV…",
  "tvInstall.connecting":
    "Conectando al televisor… Acepta la solicitud de depuración en el televisor.",
  "tvInstall.installing":
    "Instalando… Mantén el teléfono y el televisor conectados a la red.",
  "tvInstall.success": "Jingkan para TV se ha instalado",
  "tvInstall.finish":
    "Abre Jingkan en el televisor y desactiva la depuración ADB cuando termines.",
  "tvInstall.error.manifest":
    "No se pudo consultar la versión para TV. Comprueba la conexión y vuelve a intentarlo.",
  "tvInstall.error.address":
    "Introduce la dirección IPv4 local del televisor y un puerto válido.",
  "tvInstall.error.download":
    "No se pudo descargar la versión para TV. Comprueba la conexión y el espacio libre del teléfono y vuelve a intentarlo.",
  "tvInstall.error.local":
    "No se pudo leer o guardar el APK. Comprueba el archivo y el espacio libre del teléfono.",
  "tvInstall.error.importTimeout":
    "Se agotó el tiempo de espera al leer el APK. Guarda el archivo en tu teléfono y vuelve a seleccionarlo.",
  "tvInstall.error.verify":
    "Error de verificación. Usa el APK completo de Jingkan para TV con una firma válida de Jingkan.",
  "tvInstall.error.connect":
    "No se pudo conectar al televisor. Comprueba la dirección IP, el puerto y los ajustes de depuración ADB del televisor.",
  "tvInstall.error.denied":
    "El televisor no ha autorizado la conexión. Inténtalo de nuevo y selecciona «Permitir» en el televisor.",
  "tvInstall.error.install":
    "Error de instalación. Comprueba el espacio libre y las restricciones de instalación del televisor.",
  "tvInstall.error.incompatible": "Este paquete no es compatible con tu televisor.",
  "tvInstall.error.newer":
    "La versión instalada en el televisor es más reciente que el APK seleccionado. Elige un APK más reciente.",
  "tvInstall.error.network":
    "Conecta el teléfono a la misma red doméstica que el televisor y vuelve a intentarlo.",
  "update.check": "Buscar actualizaciones",
  "update.currentVersion": "Versión actual",
  "update.title": "Actualización de la aplicación",
  "update.unsupportedPlatform":
    "Esta plataforma no admite actualizaciones desde la aplicación.",
  "update.error.notConfigured":
    "El servicio de actualizaciones no está configurado.",
  "update.error.unpublished":
    "Aún no hay actualizaciones publicadas. Inténtalo más tarde.",
  "update.error.manifest": "Los datos de la actualización están incompletos.",
  "update.error.server":
    "El servicio de actualizaciones no responde. Inténtalo más tarde.",
  "update.error.network":
    "No se pudieron buscar actualizaciones. Comprueba la conexión.",
  "update.error.timeout":
    "La búsqueda ha tardado demasiado. Comprueba la conexión.",
  "update.error.unsupportedBuild":
    "Esta instalación no admite actualizaciones internas. Instala el paquete oficial.",
  "update.error.packageMismatch":
    "Esta actualización no corresponde a la aplicación instalada.",
  "update.error.androidVersion":
    "La nueva versión requiere una versión más reciente de Android.",
  "update.error.architecture":
    "La nueva versión no es compatible con el procesador del dispositivo.",
  "update.error.download":
    "Error de descarga. Comprueba la conexión y el espacio disponible.",
  "update.error.downloadTimeout":
    "La descarga ha tardado demasiado. Comprueba la conexión y vuelve a intentarlo.",
  "update.error.cancel":
    "No se pudo cancelar la descarga por completo. Inténtalo de nuevo.",
  "update.error.permissionStatus":
    "No se pudo comprobar el permiso de instalación. Vuelve e inténtalo de nuevo.",
  "update.error.permissionRequired":
    "Permite que Jingkan instale aplicaciones.",
  "update.error.checksum":
    "El paquete no ha superado la verificación. Descárgalo de nuevo.",
  "update.error.incomplete":
    "La descarga del paquete está incompleta. Descárgalo de nuevo.",
  "update.error.wrongPackage":
    "El paquete pertenece a otra aplicación. Se ha detenido la actualización.",
  "update.error.wrongVersion":
    "La versión del paquete no es válida para esta actualización.",
  "update.error.wrongSignature":
    "La firma del paquete no coincide con la de la aplicación. Actualización detenida.",
  "update.error.openSettings":
    "No se pudo abrir el permiso de instalación. Actívalo en los ajustes del sistema.",
  "update.error.openInstaller":
    "No se pudo abrir el instalador del sistema. Inténtalo de nuevo.",
  "update.error.serviceUnavailable":
    "El servicio de descarga o instalación no está disponible. Revisa los ajustes del sistema.",
  "update.error.generic": "No se pudo actualizar. Inténtalo más tarde.",
  "update.recheck": "Volver a buscar",
  "update.checking": "Buscando actualizaciones…",
  "update.cancelCheck": "Cancelar búsqueda",
  "update.current": "Tienes la última versión",
  "update.available": "Nueva versión disponible",
  "update.download": "Descargar actualización",
  "update.downloading": "Descargando actualización…",
  "update.cancelDownload": "Cancelar descarga",
  "update.verifying": "Verificando el paquete…",
  "update.cancel": "Cancelar actualización",
  "update.ready": "Actualización lista",
  "update.install": "Instalar actualización",
  "update.permissionRequired": "Se necesita permiso para instalar",
  "update.allowInstall": "Permitir instalación",
  "update.openingInstaller": "Abriendo el instalador…",
  "update.installerOpened": "Instalador abierto",
  "update.reopenInstaller": "Volver a abrir el instalador",
  "update.incomplete": "Actualización incompleta",
  "update.redownload": "Descargar de nuevo",
  "update.retryInstall": "Reintentar instalación",
  "update.releaseNotes": "Novedades de la versión",
  "update.notificationTitle": "Actualización de Jingkan",
  "update.notificationDescription": "Descargando paquete de instalación",
  "favorite.removeNamed": "Quitar {channelName} de favoritos",
  "favorite.addNamed": "Añadir {channelName} a favoritos",
  "history.removeFailed":
    "No se pudo eliminar la entrada del historial. Inténtalo de nuevo.",
  "history.clearFailed": "No se pudo borrar el historial. Inténtalo de nuevo.",
  "app.name": "Jingkan TV",
  "app.screenFailed": "No se puede mostrar la página",
  "app.screenFailedHint":
    "Vuelve a abrir la página. Tus fuentes y favoritos siguen en el dispositivo.",
  "app.reopen": "Volver a abrir la página",
  "channel.unreachable": "Conexión no disponible",
  "channel.removed": "Este canal ya no está en la lista",
  "history.entryLabel": "{channelName}, historial",
  "player.currentChannelSuffix": ", canal actual",
  "player.play": "Reproducir",
  "history.deleteEntry": "Eliminar {channelName} del historial",
  "history.removeEntry": "Eliminar",
  "history.removeEntryDescription":
    "Solo se eliminará esta entrada del historial. Tus canales y favoritos se conservarán.",
  "common.delete": "Eliminar",
  "favorite.remove": "Quitar de favoritos",
  "navigation.favorites": "Favoritos",
  "filter.all": "Todos",
  "filter.allGroups": "Todos (grupo)",
  "common.dismiss": "Cerrar aviso",
  "common.back": "Volver",
  "backup.error.invalid":
    "Copia no válida o incompleta. Elige una copia exportada desde Jingkan TV.",
  "backup.error.tooLarge": "La copia supera los 32 MB.",
  "backup.error.unsupportedVersion":
    "Versión de copia incompatible. Actualiza Jingkan TV e inténtalo de nuevo.",
  "playlist.read.cancelled": "Importación cancelada",
  "playlist.read.timeout":
    "La lectura ha tardado demasiado. Comprueba la conexión.",
  "playlist.read.playlistTooLarge":
    "La lista supera los {maxMiB} MB. Divídela antes de importarla.",
  "playlist.read.encoding":
    "Codificación desconocida. Guarda el archivo en UTF-8.",
  "playlist.read.networkPermission": "Primero permite el acceso a la red",
  "playlist.read.forbidden":
    "El servidor ha denegado el acceso. Consulta con el proveedor si el enlace ha caducado.",
  "playlist.read.notFound": "No se encontró la lista. Comprueba el enlace.",
  "playlist.read.server":
    "El servidor no responde (código {statusCode}). Inténtalo más tarde.",
  "playlist.read.sizeLimit": "La lista supera los {maxMiB} MB",
  "playlist.read.emptyResponse":
    "El servidor no devolvió contenido. Comprueba el enlace.",
  "playlist.read.connectionTimeout":
    "La conexión o la lectura ha tardado demasiado. Inténtalo de nuevo.",
  "playlist.read.incomplete":
    "Lectura incompleta. Comprueba la conexión o el enlace.",
  "playlist.read.inaccessible":
    "No se puede abrir el archivo seleccionado. Elige otro.",
  "playlist.read.fileTooLarge":
    "El archivo supera los {maxMiB} MB. Elige uno más pequeño.",
  "library.error.duplicateUrl":
    "Otra fuente ya usa esta dirección de suscripción.",
  "library.error.sourceDeleted": "La fuente se ha eliminado.",
  "library.error.refreshSuperseded":
    "Otra actualización ha sustituido a esta. Vuelve a actualizar.",
  "library.error.noChannels":
    "No hay canales válidos. Se han conservado los datos anteriores.",
  "library.error.incompleteImport":
    "Importación incompleta. Vuelve a importar.",
  "library.error.newerDatabase":
    "Una versión más reciente creó los datos locales. Actualiza la aplicación.",
  "library.error.channelUnavailable": "El canal ya no está disponible.",
  "playlist.parse.empty": "El archivo está vacío.",
  "playlist.parse.format":
    "Formato desconocido. Usa M3U o un TXT con «nombre,URL».",
  "playlist.parse.encoding":
    "Codificación desconocida. Guarda el archivo en UTF-8 antes de importarlo.",
  "playlist.parse.tooLarge":
    "La lista supera los {maxMiB} MB. Divídela antes de importarla.",
  "playlist.parse.lineTooLong": "La lista contiene una línea demasiado larga.",
  "playlist.parse.tooManyEntries":
    "La lista supera las 20 000 entradas. Divídela antes de importarla.",
  "playlist.parse.streamInsteadOfPlaylist":
    "Es un enlace a un solo canal. Usa el enlace a una lista.",
  "playlist.parse.noChannels":
    "La lista no contiene canales válidos para importar.",
  "playlist.parse.cancelled": "Importación cancelada.",
  "playlist.parse.unnamedChannel": "Canal sin nombre",
  "playlist.parse.missingUrl": "Falta la URL tras los datos del canal",
  "playlist.parse.missingMetadata":
    "Faltan los datos del canal antes de la URL",
  "playlist.parse.invalidMetadata": "Datos del canal no válidos",
  "playlist.parse.invalidUrl": "URL no válida",
  "playlist.parse.unsafeUrl": "Dirección restringida o acceso denegado",
  "playlist.parse.unsupportedUrl": "Tipo de dirección no admitido",
  "playlist.parse.relativeUrl":
    "Dirección relativa sin resolver en un archivo local",
  "playlist.parse.duplicateChannel": "Canal duplicado",
  "playlist.parse.duplicateRoute": "Transmisión duplicada",
  "url.error.invalid": "Dirección no válida.",
  "url.error.unsafe":
    "La dirección está restringida. Comprueba si el enlace contiene credenciales, un puerto bloqueado o una dirección reservada.",
  "url.error.privateNetwork":
    "El acceso a la red local está desactivado. No se puede conectar a esta dirección.",
  "url.error.unsupported": "Solo se admiten direcciones HTTP o HTTPS.",
  "url.error.relative":
    "Introduce la dirección completa con http:// o https:// al principio.",
  "source.network": "Fuente de red",
  "navigation.channels": "Canales",
  "navigation.recent": "Recientes",
  "navigation.settings": "Ajustes",
  "source.manage": "Gestionar fuentes",
  "history.clearAll": "Borrar historial",
  "history.clear": "Borrar",
  "history.finishManaging": "Terminar de editar el historial",
  "history.manage": "Gestionar historial",
  "common.done": "Listo",
  "channel.search.placeholder": "Buscar por nombre de canal",
  "channel.search.action": "Buscar",
  "channel.search.clear": "Limpiar búsqueda",
  "filter.collapseSources": "Contraer filtro de fuentes",
  "filter.expandSources": "Expandir filtro de fuentes",
  "filter.source": "Fuente",
  "filter.sourceToggle": "Fuente {indicator}",
  "filter.clearSource": "Quitar filtro de fuente",
  "filter.chooseSource": "Seleccionar fuente",
  "filter.allSources": "Todas las fuentes",
  "library.loading": "Leyendo canales…",
  "library.retry": "Volver a leer los canales",
  "library.noSources": "Aún no hay fuentes",
  "library.noEnabledSources": "Todas las fuentes están desactivadas",
  "library.onboarding": "Empieza con una lista",
  "library.noMatches": "No se encontraron canales",
  "library.noFavorites": "No hay favoritos para mostrar",
  "library.noHistory": "Aún no hay historial",
  "library.noAvailableChannels": "No hay canales disponibles",
  "library.favoriteHint": "Toca la estrella junto a un canal para guardarlo",
  "library.addPlaylist": "Añadir lista",
  "library.importFile": "Importar desde un archivo",
  "library.clearSearchAndFilters": "Limpiar búsqueda y filtros",
  "library.clearSearch": "Limpiar búsqueda",
  "library.viewAll": "Ver todos los canales",
  "library.loadingList": "Cargando canales",
  "library.loadingMore": "Leyendo los demás canales…",
  "consent.collapse": "Mostrar menos",
  "consent.details": "Ver detalles ›",
  "consent.network.title": "¿Permitir el acceso de las fuentes a la red?",
  "consent.network.serverAccess":
    "Al importar, reproducir o comprobar, el servidor recibe tu IP y la solicitud",
  "consent.network.httpRisk":
    "El contenido HTTP sin cifrar puede ser leído o modificado",
  "consent.network.mobileDataPossible":
    "Es posible que estés usando datos móviles",
  "consent.network.mobileDataCost": "Pueden aplicarse cargos por datos móviles",
  "consent.network.revocable":
    "Puedes desactivarlo en Ajustes → Red de las fuentes",
  "common.decline": "Ahora no",
  "common.allow": "Permitir",
  "consent.network.disclosure":
    "La aplicación se conecta directamente a las fuentes que elijas. Sus servidores reciben tu IP y tus solicitudes. El tráfico HTTP puede leerse o modificarse. Incluso con un enlace HTTPS, el contenido y las redirecciones pueden no estar cifrados. La resolución de nombres y las redirecciones pueden llevar a otras direcciones o a dispositivos de tu red local. Usa solo fuentes de confianza que tengas derecho a utilizar. Este permiso cubre la importación en línea, la reproducción y la comprobación de direcciones. Los logotipos requieren un permiso aparte. Si retiras el permiso en los ajustes, la reproducción y las tareas de red se detendrán.",
  "common.confirm": "Confirmar",
  "common.cancel": "Cancelar",
  "consent.logos.title": "¿Mostrar logotipos de canales?",
  "consent.logos.serverAccess": "El servidor de imágenes verá tu dirección IP",
  "consent.logos.mobileData": "Pueden consumirse datos móviles",
  "consent.logos.disableAnytime": "Puedes desactivarlos en los ajustes",
  "consent.logos.disclosure":
    "Se cargarán los logotipos HTTPS de la lista. El servidor de imágenes verá tu IP y se pueden consumir datos móviles. Solo se muestran logotipos. Si faltan o no cargan, se verá la inicial del canal. Las redirecciones pueden salir de HTTPS. Puedes desactivarlos en los ajustes.",
  "consent.logos.allow": "Permitir logotipos",
  "consent.background.title": "¿Permitir reproducción en segundo plano?",
  "consent.background.continuePlayback":
    "La reproducción seguirá al cambiar de aplicación o bloquear la pantalla",
  "consent.background.powerAndData": "Seguirá consumiendo batería y datos",
  "consent.background.disclosure":
    "La reproducción en línea continuará al cambiar de aplicación o bloquear la pantalla. Aparecerán controles multimedia del sistema y se seguirán consumiendo batería y datos.",
  "consent.background.allow": "Permitir reproducción en segundo plano",
  "consent.background.later": "Más tarde",
  "onboarding.headline": "Reproduce tus propias listas.",
  "onboarding.description":
    "La aplicación no incluye fuentes. Añade un enlace de confianza o un archivo M3U/TXT que tengas derecho a utilizar.",
  "onboarding.addLink": "Añadir enlace a una lista",
  "player.stop": "Detener reproducción",
  "onboarding.tagline": "Quédate con los canales que quieras ver",
  "library.reopen": "Volver a abrir los datos locales",
  "library.openFailed":
    "No se pudieron abrir los datos locales. Siguen en el dispositivo.",
  "consent.network.finishRevocation":
    "Completa primero la retirada del permiso de red en los ajustes",
  "consent.network.saveFailed":
    "No se pudo guardar el permiso de red. Inténtalo de nuevo.",
  "consent.network.offline":
    "No hay conexión. Conéctate y vuelve a intentarlo.",
  "consent.network.mobileDataTitle": "¿Usar datos móviles?",
  "consent.network.mobileDataDescription":
    "Descargar listas o ver emisiones consume datos. Si continúas, no se te volverá a preguntar hasta que te conectes a una red wifi.",
  "common.continue": "Continuar",
  "settings.error.enableLogos":
    "No se pudo activar la visualización de logotipos. Inténtalo de nuevo.",
  "settings.error.disableLogos":
    "No se pudo desactivar la visualización de logotipos. Inténtalo de nuevo.",
  "settings.error.save": "No se guardaron los ajustes. Inténtalo de nuevo.",
  "settings.error.backgroundPlayback":
    "No se guardó el ajuste de reproducción en segundo plano. Inténtalo de nuevo.",
  "favorite.countDelayed":
    "Añadido a favoritos. El total se actualizará más tarde.",
  "favorite.saveFailed": "No se guardaron los favoritos. Inténtalo de nuevo.",
  "history.clearTitle": "¿Borrar el historial?",
  "history.clearDescription":
    "Solo se borrará el historial. Se conservarán los canales y favoritos.",
  "playlist.check.saveFailed":
    "No se guardaron los resultados de la prueba. Los canales no han cambiado.",
  "history.recordFailed": "No se añadió esta reproducción al historial",
  "library.loadMoreFailed":
    "No se pudieron leer los demás canales. Los que se muestran siguen disponibles.",
  "library.loadFailed":
    "No se pudieron leer los datos. Siguen en el dispositivo.",
  "source.deleteTitle": "¿Eliminar «{sourceName}»?",
  "source.deleteDescription":
    "Se eliminarán esta fuente y sus canales ({count}). Los canales que no queden en otra fuente también se eliminarán de favoritos y del historial. No se puede deshacer en la aplicación. El archivo original se conservará.",
  "source.deletedPlaybackStopped": "Fuente eliminada. Reproducción detenida.",
  "source.deleteFailed": "No se pudo eliminar. Inténtalo de nuevo.",
  "source.disabledPlaybackStopped":
    "Fuente desactivada. Reproducción detenida.",
  "source.enableFailed": "No se pudo activar la fuente. Inténtalo de nuevo.",
  "source.disabledNamed": "Fuente desactivada · {sourceName}",
  "source.enable": "Activar fuente",
  "source.enabling": "Activando…",
  "source.disabledFavoritesFailed": "No se pudieron cargar algunos favoritos. Inténtalo de nuevo.",
  "source.disableFailed":
    "No se pudo desactivar la fuente. Inténtalo de nuevo.",
  "consent.network.revokeTitle": "¿Retirar el permiso de red?",
  "consent.network.revokeDescription":
    "Se detendrá la reproducción y se cancelará la importación. Se te volverá a informar antes del próximo acceso a la red.",
  "consent.network.revoke": "Retirar permiso",
  "consent.network.revoked": "Permiso retirado. Reproducción detenida.",
  "consent.network.revokeFailed":
    "No se guardó la retirada del permiso. Inténtalo de nuevo.",
  "settings.data.clearTitle": "¿Borrar todos los datos?",
  "settings.data.clearDescription":
    "Se borrarán las listas, los favoritos, el historial y los ajustes. No podrás recuperarlos desde la aplicación. Se conservarán los archivos originales.",
  "settings.data.clear": "Borrar",
  "settings.data.clearFailed":
    "No se pudieron borrar los datos. Inténtalo de nuevo.",
  "channel.unavailable": "Canal no disponible",
  "channel.loadFailed": "No se pudo leer el canal. Inténtalo de nuevo.",
  "playlist.keepEditing": "Seguir editando",
  "playlist.backToDiscard":
    "Pulsa Atrás de nuevo para descartar los cambios sin guardar.",
  "playlist.import.duplicate":
    "«{sourceName}» ya utiliza esta dirección. Cambia la dirección o edita la fuente existente.",
  "playlist.import.discardTitle": "¿Descartar esta importación?",
  "playlist.import.discardDescription":
    "Se perderán los datos sin guardar y la vista previa. Los canales existentes se conservarán.",
  "playlist.import.discard": "Descartar",
  "playlist.import.selectFileFirst": "Elige primero un archivo",
  "playlist.import.parseFailed":
    "No se pudo procesar la lista. Revisa su contenido.",
  "playlist.import.savedReopen": "Guardado. Vuelve a abrir el canal.",
  "playlist.import.saveFailed":
    "No se pudo guardar. Se conservaron los datos anteriores.",
  "playlist.import.sourceBusy":
    "La fuente se está actualizando o se ha eliminado. Inténtalo más tarde.",
  "playlist.check.incomplete": "Prueba incompleta. Puedes volver a intentarlo.",
  "player.channels.title": "Lista de canales",
  "player.channels.close": "Cerrar lista de canales",
  "player.channels.dismissHint": "Cerrar indicación de selección de canal",
  "player.channels.loading": "Cargando canales",
  "player.channels.adjustFilters": " o ajustar los filtros",
  "player.channels.noMatches":
    "Sin coincidencias. Prueba a limpiar la búsqueda{filterHint}.",
  "player.channels.noHistory": "Aún no hay canales recientes",
  "player.channels.noFavorites": "No hay canales favoritos disponibles",
  "player.audioPlaying": "Escuchando audio",
  "player.showControlsHint": "{channelName}, toca para mostrar los controles",
  "player.hideControls": "Ocultar controles",
  "player.showControls": "Mostrar controles",
  "player.expand": "Ampliar reproductor, {channelName}",
  "player.landscape": "Pantalla completa horizontal",
  "player.returnToChannels": "Volver a los canales",
  "player.returnToMiniPlayer":
    "Volver a los canales y seguir en una ventana pequeña",
  "player.close": "Cerrar reproductor",
  "player.listenLocked": "Escuchar con la pantalla bloqueada",
  "player.orientationFailed":
    "No se pudo girar la pantalla. Puedes seguir viendo el canal o salir de pantalla completa.",
  "player.exitFullscreen": "Salir de pantalla completa",
  "player.exitLandscape": "Salir del modo horizontal",
  "app.shortName": "Jingkan",
  "player.background.title": "Seguir escuchando con la pantalla bloqueada",
  "player.background.description":
    "Activa la reproducción en segundo plano para seguir escuchando al cambiar de aplicación o bloquear la pantalla y usar los controles del sistema. Se seguirán usando batería y datos. El vídeo puede seguir descargándose incluso en modo de audio.",
  "player.background.foregroundOnly": "Escuchar solo en primer plano",
  "player.background.enable": "Activar reproducción en segundo plano",
  "player.routes.select": "Seleccionar transmisión",
  "player.routes.countPrefix": "Total: ",
  "player.routes.countSuffix": " transmisiones",
  "player.routes.close": "Cerrar selector de transmisión",
  "player.routes.currentSuffix": ", fuente actual",
  "player.routes.entryLabel":
    "Transmisión {position}{qualitySuffix}{sourceSuffix}{currentSuffix}",
  "player.routes.routesSuffix": " transmisiones",
  "player.routes.lastCheck": "Última vez",
  "player.routes.failedHint": "Prueba fallida. Toca para reintentar.",
  "player.brightness": "Brillo",
  "player.volume": "Volumen",
  "player.routePrefix": "Transmisión: ",
  "player.watchingLive": "Viendo en directo",
  "player.liveNoReplay": "En directo, sin repetición",
  "player.live": "En directo",
  "player.goLive": "Volver al directo",
  "player.replayProgress": "Progreso de la repetición",
  "player.progress": "Progreso de reproducción",
  "player.seekForward": "Avanzar {count} segundos",
  "player.seekBackward": "Retroceder {count} segundos",
  "player.status.paused": "En pausa",
  "player.status.checkingNetwork": "Comprobando la red",
  "player.status.connecting": "Conectando",
  "player.status.playing": "Reproduciendo",
  "player.status.buffering": "Cargando búfer",
  "player.status.mobileData": "Usando datos móviles",
  "player.status.mobileDataReset":
    "No se volverá a preguntar hasta que te conectes a una red wifi",
  "player.status.permissionRequired": "Falta el permiso de red",
  "player.status.allowInSettings":
    "Permite el acceso en los ajustes para reproducir",
  "player.status.offline": "Sin conexión",
  "player.status.waitingForNetwork": "Esperando a que vuelva la conexión",
  "player.status.timeout":
    "La conexión ha tardado demasiado. Puedes reintentar.",
  "player.status.routeUnavailable": "Esta transmisión no está disponible",
  "player.status.liveEnded": "La emisión ha terminado",
  "player.status.loadingSlowly": "La carga está tardando más de lo habitual",
  "player.status.loading": "Cargando",
  "player.mobileDataQuestion":
    "La reproducción usará datos móviles. ¿Continuar?",
  "player.useMobileData": "Reproducir con datos móviles",
  "player.dismissDataReminder": "No volver a preguntar",
  "player.dismissDataReminderHint":
    "No volver a preguntar (se puede reactivar en los ajustes)",
  "player.networkSlow": "Conexión lenta. Cargando…",
  "player.connectingRoute": "Conectando a la fuente {position}/{total}",
  "player.pause": "Pausar",
  "player.retry": "Reintentar",
  "player.pausedInBackground": "En pausa al pasar a segundo plano",
  "player.interrupted": "Reproducción interrumpida",
  "player.switchRoute": "Cambiar transmisión",
  "player.switchRouteHint":
    "Transmisión: {sourceName}. Total: {count}. Toca para cambiar.",
  "player.showRouteHint":
    "Transmisión: {sourceName}. Toca para ver la dirección.",
  "player.unfavorite": "Quitar el canal actual de favoritos",
  "player.favorite": "Añadir el canal actual a favoritos",
  "player.pictureInPicture": "Imagen en imagen",
  "player.enterPictureInPicture": "Activar imagen en imagen",
  "player.pictureInPictureFailed": "No se pudo activar imagen en imagen",
  "player.pictureInPictureHelp":
    "Permite el modo de imagen en imagen para Jingkan en el sistema y vuelve a intentarlo cuando empiece el vídeo. Si saliste con el botón Atrás y volviste a abrir la aplicación, ciérrala desde las aplicaciones recientes y prueba otra vez.",
  "player.unmute": "Activar sonido",
  "player.mute": "Silenciar",
  "player.watchVideo": "Ver vídeo",
  "player.listenAudio": "Escuchar audio",
  "common.unknown": "Desconocido",
  "about.version": "Versión {version}",
  "about.player": "Acerca del reproductor",
  "about.introduction":
    "Jingkan TV reproduce las listas que añadas. No incluye ni ofrece fuentes. Usa solo listas de confianza que tengas derecho a utilizar.",
  "about.playlistSupport":
    "Importa desde un enlace o un archivo M3U/TXT. Si un canal tiene varias direcciones, elige una en el selector de transmisión. Si se agota el tiempo de conexión o se producen ciertos errores de red o de reproducción, se probarán otras transmisiones. La reproducción depende de la fuente, la red y el dispositivo.",
  "about.privacy": "Privacidad y datos",
  "about.localStorage":
    "No hace falta una cuenta. Las fuentes, direcciones completas (que pueden incluir tokens de acceso), canales, favoritos, historial y preferencias se guardan en el dispositivo. El historial conserva hasta 100 canales.",
  "about.externalRequests":
    "La reproducción, la importación y las pruebas contactan con los servidores correspondientes. Los logotipos también usan servicios externos que pueden recibir tu IP y tus solicitudes.",
  "about.deletion":
    "Gestiona el historial en Recientes o borra todos los datos locales en Ajustes. Los archivos de listas originales y las copias exportadas se conservan.",
  "about.backups":
    "La copia JSON incluye fuentes, canales, favoritos y algunas preferencias. Excluye el historial y los permisos de red y logotipos. No está cifrada y puede contener direcciones completas y tokens. Guárdala en un lugar seguro. La exportación solo está disponible en Android.",
  "about.backgroundPlayback": "Reproducción en segundo plano",
  "about.backgroundDescription":
    "La reproducción en segundo plano está activada de forma predeterminada. Al cambiar de aplicación o bloquear la pantalla, la reproducción puede continuar con los controles del sistema y consumir batería y datos. Depende de las restricciones del sistema.",
  "about.network": "Acceso a la red",
  "about.logosDescription":
    "Los logotipos están desactivados de forma predeterminada y requieren un permiso aparte. Solo se aceptan direcciones HTTPS, aunque las redirecciones pueden no estar cifradas. Si un logotipo no carga, se muestra la inicial del canal.",
  "about.openSource": "Componentes de código abierto",
  "about.licenses":
    "Utiliza Expo, React Native, Expo Video, SQLite y otros componentes de código abierto. Consulta THIRD_PARTY_NOTICES.txt en el paquete.",
  "about.title": "Acerca de Jingkan TV",
  "backup.failed":
    "No se completó la operación de copia de seguridad. Inténtalo de nuevo.",
  "backup.exportTitle": "¿Exportar una copia de este dispositivo?",
  "backup.exportDescription":
    "La copia contiene fuentes, canales, favoritos y algunas preferencias. No incluye el historial ni los permisos de red y logotipos. El archivo no está cifrado y puede incluir direcciones completas y tokens de acceso. Guárdalo en un lugar seguro.",
  "backup.chooseDirectory": "Elegir carpeta de destino",
  "backup.saved": "Copia guardada",
  "backup.fileError": "El archivo no se puede abrir o supera los 32 MB",
  "backup.restoreTitle": "¿Reemplazar los datos locales con esta copia?",
  "backup.restoreDescription":
    "Se restaurarán las fuentes ({sourceCount}) y los favoritos ({favoriteCount}). Se reemplazarán las fuentes, los canales, los favoritos y los ajustes actuales. Se borrará el historial actual, ya que la copia no contiene historial. Tendrás que volver a permitir la red y los logotipos.",
  "backup.exportFirst":
    " Se recomienda exportar primero una copia del dispositivo.",
  "backup.replace": "Reemplazar y restaurar",
  "backup.restored":
    "Copia restaurada. Se han restablecido los permisos de red.",
  "backup.title": "Copia de seguridad",
  "backup.processing": "Procesando la copia…",
  "backup.export": "Exportar",
  "backup.exportAction": "Exportar copia",
  "backup.restore": "Restaurar",
  "backup.restoreAction": "Restaurar desde una copia",
  "source.title": "Fuentes de canales",
  "source.otherConfigurations": "Otras configuraciones ({count})",
  "settings.diagnostics.title": "Registros de diagnóstico",
  "settings.diagnostics.description":
    "Los registros se guardan en el dispositivo. Si la aplicación se cierra inesperadamente, vuelve a abrirla para exportarlos.",
  "settings.diagnostics.failed":
    "No se pudo completar la operación con los registros. Inténtalo de nuevo.",
  "settings.diagnostics.export": "Exportar informe de diagnóstico",
  "settings.diagnostics.clear": "Borrar registros",
  "settings.diagnostics.clearTitle": "¿Borrar los registros de diagnóstico?",
  "source.count": "{count} fuentes",
  "settings.network.privacy": "Red y privacidad",
  "settings.network.playback": "Reproducción y red",
  "settings.network.sourceAccess": "Acceso de las fuentes a la red",
  "settings.network.revocationUnsaved": "Retirada del permiso sin guardar",
  "settings.network.allowed": "activada",
  "settings.network.denied": "desactivada",
  "settings.network.revocationWarning":
    "No se guardó la retirada. El permiso puede seguir activo.",
  "settings.network.consentHint":
    "Activa para leer y aceptar las condiciones de red. Desactiva para retirar el permiso.",
  "settings.network.disableUnsaved": "Acceso a la red: cambio sin guardar",
  "settings.network.retryRevocation": "Volver a guardar la retirada",
  "settings.network.allowPrivate": "Permitir direcciones de red local",
  "settings.network.accessTitle": "Red de las fuentes",
  "settings.network.accessSummary": "Red {remote} · LAN {local}",
  "settings.network.sourceHint":
    "Permite descargar listas, comprobar enlaces y ver canales.",
  "settings.network.sourceOnHint":
    "Al desactivarlo, se detienen la reproducción y las descargas. Conservas los canales guardados.",
  "settings.network.allowPrivateHint":
    "Accede a listas y canales de tu router o servidor doméstico.",
  "settings.network.privateNeedsNetwork":
    "Para descargar o ver canales, activa también «Acceso de las fuentes a la red».",
  "consent.local.title": "¿Permitir direcciones de red local?",
  "consent.local.trust": "Esta fuente usa una dirección local. Continúa solo si confías en ella.",
  "consent.local.scope": "Se aplica a todas las fuentes. Puedes desactivarlo en Ajustes → Red de las fuentes.",
  "consent.local.allow": "Permitir y continuar",
  "settings.network.logos": "Logotipos de canales",
  "settings.network.requiresPermission":
    "Permite primero el acceso de las fuentes a la red",
  "settings.network.showLogos": "Mostrar logotipos",
  "settings.network.logosUnsaved": "Desactivación de logotipos sin guardar",
  "settings.network.retryPending": "Pendiente de reintento",
  "settings.network.retrySave": "Reintentar guardado",
  "settings.network.retryLogos":
    "Volver a guardar la desactivación de logotipos",
  "settings.network.mobileDataReminder": "Aviso de datos móviles",
  "settings.network.backgroundHint":
    "Sigue reproduciendo al cambiar de aplicación o bloquear la pantalla. Consume datos.",
  "settings.network.miniPlayer": "Minirreproductor",
  "settings.network.miniPlayerHint":
    "La reproducción continúa en una ventana pequeña al volver a la lista. El modo de imagen en imagen del sistema se activa en el reproductor.",
  "settings.network.miniPlayerPlayback": "Reproducir en el minirreproductor",
  "settings.data.section": "Datos y aplicación",
  "settings.data.title": "Gestión de datos",
  "playlist.edit.channels": "Gestionar canales",
  "playlist.edit.options": "Opciones de fuente",
  "playlist.edit.backToChannels": "Volver a la gestión de canales",
  "playlist.edit.bulkSelect": "Selección múltiple",
  "playlist.edit.deleteSource": "Eliminar fuente",
  "playlist.edit.unsaved": "Sin guardar",
  "common.stop": "Detener",
  "playlist.check.available": "Disponible",
  "playlist.check.unavailable": "No disponible",
  "playlist.check.temporarilyUnavailable": "Temporalmente no disponible",
  "playlist.check.unknown": "Sin verificar",
  "playlist.check.updateAndCheck": "Actualizar y comprobar",
  "playlist.check.checkAvailability": "Comprobar disponibilidad",
  "playlist.check.progressHint":
    "El progreso y los resultados se mostrarán en la gestión de canales",
  "playlist.check.saveProgress":
    "Se guardarán la lista actual, la selección de canales y las comprobaciones completadas.",
  "playlist.check.stoppedProgress":
    "Comprobación detenida. Transmisiones comprobadas: {completed}/{count}.",
  "playlist.check.stopped": "Comprobación detenida",
  "playlist.check.hideAllWarning":
    "Al guardar, se ocultarán todos los canales de esta fuente.",
  "favorite.updatedCountDelayed":
    "Favoritos actualizados. El total se actualizará más tarde.",
  "playlist.check.stop": "Detener comprobación",
  "playlist.check.resume": "Continuar comprobación",
  "playlist.check.stopAndSave": "Detener y guardar",
  "playlist.check.stopAndSaveTitle":
    "¿Detener la comprobación y guardar la lista?",
  "playlist.check.stopAndSaveDescription":
    "Se conservarán todos los canales y los resultados ya obtenidos.",
  "playlist.check.updating": "Actualizando fuente…",
  "playlist.check.updateFailed":
    "No se pudo actualizar la fuente. Inténtalo de nuevo.",
  "playlist.check.completed": "Comprobación de canales completada",
  "playlist.check.reading": "Leyendo la lista…",
  "playlist.check.readNewLinkHint":
    "Toca «Actualizar y comprobar» al pie de la gestión de canales para leer el nuevo enlace",
  "playlist.check.readFailed": "No se pudo leer la lista. Inténtalo de nuevo.",
  "playlist.check.checkFailed":
    "Comprobación de canales incompleta. Inténtalo de nuevo.",
  "playlist.edit.discardChanges":
    "Descartar los cambios sin guardar de esta página.",
  "playlist.edit.visibleCount": "Canales visibles: {visible}/{count}",
  "source.enableNamed": "Activar la fuente {sourceName}",
  "playlist.edit.selectResults": "Seleccionar los resultados actuales",
  "playlist.edit.deselectResults": "Deseleccionar los resultados actuales",
  "playlist.edit.clearResults": "Quitar selección de los resultados",
  "source.disabledCount": "Desactivada · Canales: {count}",
  "settings.data.clearAll": "Borrar todos los datos",
  "playlist.edit.title": "Editar fuente",
  "playlist.edit.name": "Nombre",
  "playlist.edit.sourceName": "Nombre de la fuente",
  "playlist.edit.file": "Archivo",
  "playlist.edit.link": "Enlace",
  "playlist.edit.replaceNamedFile": "Cambiar archivo. Actual: {fileName}",
  "playlist.edit.replace": "Cambiar",
  "playlist.edit.url": "Enlace de la lista",
  "playlist.edit.saving": "Guardando…",
  "playlist.edit.reading": "Leyendo…",
  "common.save": "Guardar",
  "playlist.edit.writing":
    "Guardando los datos en el dispositivo. Podrás volver cuando termine.",
  "playlist.import.insecureChannelsSuffix": " canales sin cifrar (HTTP)",
  "playlist.import.skippedSuffix": " entradas omitidas",
  "playlist.import.collapse": "Contraer",
  "playlist.import.back": "Volver a editar",
  "playlist.import.import": "Importar",
  "playlist.import.importCount": "Importar {count} canales",
  "playlist.import.channelCount": "{count} canales",
  "playlist.import.unreachableCount":
    "{count} direcciones no responden por ahora",
  "playlist.check.testStopped": "Prueba detenida",
  "source.refreshIncomplete":
    "La actualización anterior no terminó. Se conservaron los canales.",
  "playlist.check.checkingChannel": "Comprobando {channelName}",
  "playlist.check.preparing": "Preparando la comprobación…",
  "playlist.check.progress": "Comprobando {completed}/{total}",
  "playlist.check.stopTest": "Detener prueba",
  "playlist.check.stopNamedTest": "Detener prueba de {sourceName}",
  "playlist.check.check": "Comprobar",
  "playlist.check.retry": "Volver a comprobar",
  "common.edit": "Editar",
  "source.editNamed": "Editar {sourceName}",
  "source.deleteNamed": "Eliminar {sourceName}",
  "source.disableAction": "Desactivar",
  "source.enableAction": "Activar",
  "source.saving": "Guardando",
  "source.updated": "Actualización: {date}",
  "source.refresh": "Actualizar lista",
  "playlist.import.choosePlaylistFile": "Elegir archivo de lista",
  "playlist.import.chooseFile": "Elegir archivo",
  "playlist.import.replaceFileHint": "Toca para cambiar",
  "playlist.import.optionalName": "Nombre (opcional)",
  "playlist.import.preview": "Vista previa",
  "playlist.import.add": "Añadir",
  "playlist.import.addSource": "Añadir fuente",
  "playlist.import.noSources": "Aún no hay fuentes",
  "playlist.check.resultSaveFailed":
    "No se guardaron los resultados. Puedes repetir la prueba.",
  "playlist.edit.readStopped":
    "Lectura detenida. Los cambios siguen aquí y puedes volver a guardarlos.",
  "playlist.edit.discardTitle": "¿Descartar los cambios?",
  "playlist.edit.discardDescription":
    "Se descartarán los datos sin guardar y se detendrá la lectura en curso.",
  "playlist.edit.discard": "Descartar cambios",
  "playlist.edit.missingName": "Introduce un nombre",
  "playlist.edit.missingUrl": "Introduce un enlace",
  "playlist.edit.updatedNameFailed":
    "Lista actualizada, pero no se guardó el nombre. Inténtalo de nuevo.",
  "playlist.edit.nameSaveFailed": "No se guardó el nombre. Inténtalo de nuevo.",
  "playlist.edit.updateFailed":
    "No se pudo actualizar la lista. Se conservaron los canales.",
  "playlist.edit.updateError":
    "No se pudo actualizar la lista. Se conservaron los canales. Motivo: {reason}",
  "playlist.edit.updatedCheckFailed":
    "Lista actualizada. Comprobación incompleta. Inténtalo de nuevo.",
  "playlist.edit.updatedReopen":
    "Lista actualizada. Vuelve a abrir el canal actual.",
  "playlist.edit.sourceChanged":
    "La fuente ha cambiado. Se detuvo la comprobación. Inténtalo de nuevo.",
  "playlist.edit.stale":
    "La fuente se ha actualizado. Vuelve a abrir el editor antes de guardar.",
  "playlist.edit.savedReopen": "Fuente guardada. Vuelve a abrir el canal.",
  "playlist.edit.updating": "Actualizando la lista…",
  "playlist.edit.savingPlaylist": "Guardando la lista…",
  "playlist.edit.stopping": "Deteniendo…",
  "playlist.selection.title": "Canales visibles",
  "playlist.selection.selectedCount":
    "Canales seleccionados: {selected}/{count}",
  "playlist.selection.all": "Seleccionar todos",
  "playlist.selection.none": "Deseleccionar todos",
  "playlist.selection.selectMatches": "Seleccionar resultados de búsqueda",
  "playlist.selection.deselectMatches": "Deseleccionar resultados de búsqueda",
  "playlist.selection.description":
    "Los canales seleccionados aparecerán en la lista. Al desmarcarlos se conservarán los favoritos y el historial.",
  "playlist.selection.loadFailed":
    "No se pudieron leer los canales. Inténtalo de nuevo.",
  "playlist.selection.empty": "Esta fuente no tiene canales para seleccionar",
  "playlist.selection.noMatches": "No hay canales que coincidan",
  "playlist.selection.toggleHint": "Mostrar u ocultar este canal en la lista",
  "playlist.selection.savedChannels": "Se muestran los canales guardados",
  "playlist.selection.savedChannelsAndNew":
    "Se muestran los canales guardados. Al cambiar la lista, los nuevos canales serán visibles de forma predeterminada.",
  "playlist.selection.newChannels":
    "Al cambiar la lista, los nuevos canales serán visibles de forma predeterminada.",
  "playlist.selection.discardDescription":
    "Se descartarán los cambios y la selección de canales sin guardar. Se detendrá la lectura en curso.",
  "playlist.selection.saveFailed":
    "No se pudo guardar la lista. Los cambios siguen en esta página. Toca «Guardar» para reintentar.",
  "filter.unmarked": "Sin especificar",
  "category.ungrouped": "Sin grupo",
  "category.animation": "Animación",
  "category.auto": "Motor",
  "category.business": "Economía",
  "category.classic": "Clásicos",
  "category.comedy": "Comedia",
  "category.cooking": "Cocina",
  "category.culture": "Cultura",
  "category.documentary": "Documentales",
  "category.education": "Educación",
  "category.entertainment": "Entretenimiento",
  "category.family": "Familia",
  "category.general": "Generalistas",
  "category.interactive": "Interactivos",
  "category.kids": "Infantil",
  "category.legislative": "Parlamento",
  "category.lifestyle": "Estilo de vida",
  "category.movies": "Cine",
  "category.music": "Música",
  "category.news": "Noticias",
  "category.outdoor": "Aire libre",
  "category.public": "Públicos",
  "category.relax": "Ocio",
  "category.religious": "Religión",
  "category.science": "Ciencia",
  "category.series": "Series",
  "category.shop": "Compras",
  "category.sports": "Deportes",
  "category.travel": "Viajes",
  "category.weather": "Tiempo",
  "channel.geoBlocked": "Restricción regional",
  "channel.partTime": "Horario limitado",
  "quality.low": "Baja definición",
  "quality.sd": "Definición estándar",
  "quality.hd": "Alta definición",
  "quality.uhd": "Ultra alta definición",
  "quality.unknown": "Calidad desconocida",
  "date.today": "Hoy",
  "date.yesterday": "Ayer",
  "date.daysAgo": "Hace {count} días",
  "settings.appearance.language": "Idioma de la interfaz",
  "settings.appearance.theme": "Tema de la interfaz",
  "settings.appearance.title": "Apariencia e idioma",
  "settings.appearance.light": "Claro",
  "settings.appearance.dark": "Oscuro",
  "settings.appearance.themeSaveFailed":
    "No se guardó el tema. Inténtalo de nuevo.",
  "settings.appearance.system": "Seguir al sistema",
  "settings.appearance.languageSaveFailed":
    "No se guardó el idioma. Inténtalo de nuevo.",
  "player.routes.count": "{count} transmisiones",
  "playlist.import.skippedCount": "{count} entradas omitidas",
  "playlist.import.insecureChannelCount":
    "{count} canales usan HTTP sin cifrar",
  "playlist.import.insecureRouteCount":
    "{count} transmisiones usan HTTP sin cifrar",
  "common.labelValue": "{label}: {value}",
  "player.routes.numbered": "Transmisión {position}",
  "player.routes.failedAt":
    "La comprobación falló ({time}). Toca para reintentar.",
  "common.listSeparator": ", ",
  "common.clauseSeparator": ", ",
} satisfies Record<MessageKey, string>;

export const esOne = {
  "sleep.activeUntil": "Queda {count} min · Se detendrá a las {time}",
  "player.seekForward": "Avanzar {count} segundo",
  "player.seekBackward": "Retroceder {count} segundo",
  "source.count": "{count} fuente",
  "playlist.import.importCount": "Importar {count} canal",
  "playlist.import.channelCount": "{count} canal",
  "playlist.import.unreachableCount": "{count} dirección no responde por ahora",
  "date.daysAgo": "Hace {count} día",
  "player.routes.count": "{count} transmisión",
  "playlist.import.skippedCount": "{count} entrada omitida",
  "playlist.import.insecureChannelCount": "{count} canal usa HTTP sin cifrar",
  "playlist.import.insecureRouteCount":
    "{count} transmisión usa HTTP sin cifrar",
} satisfies Partial<Record<MessageKey, string>>;
