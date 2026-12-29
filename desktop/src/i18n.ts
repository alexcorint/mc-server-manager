export type Locale = "es" | "en";

export function detectSystemLocale(): Locale {
  if (typeof navigator === "undefined") return "en";
  const candidates = [
    ...(navigator.languages ?? []),
    navigator.language,
  ].filter(Boolean);

  for (const tag of candidates) {
    const base = tag.toLowerCase().split("-")[0];
    if (base === "es") return "es";
    if (base === "en") return "en";
  }
  return "en";
}

export interface AppMessages {
  // Server states
  stateOnline: string;
  stateStarting: string;
  stateStopping: string;
  stateRestarting: string;
  stateOffline: string;
  // RAM hints
  ramStopped: string;
  ramCritical: string;
  ramHigh: string;
  ramStable: string;
  // Topbar & window controls
  sync: string;
  syncTitle: string;
  themeDark: string;
  themeLight: string;
  themeToggleTitle: string;
  minimize: string;
  maximize: string;
  restore: string;
  close: string;
  loading: string;
  // Left column
  usage: string;
  players: string;
  playersOffline: string;
  playersEmpty: string;
  start: string;
  stop: string;
  restart: string;
  forceKill: string;
  forceKillTitle: string;
  uptime: string;
  // Center header
  local: string;
  net: string;
  status: string;
  port: string;
  copyLocalTitle: string;
  copyPublicTitle: string;
  publicIpFailedTitle: string;
  publicIpLoadingTitle: string;
  publicIpUnavailable: string;
  publicIpLoading: string;
  copyPortTitle: string;
  // Polymorphic panel & logs
  panelAria: string;
  tabConsole: string;
  tabPlayers: string;
  tabProperties: string;
  tabBackups: string;
  managePlayersTitle: string;
  // Players management panel
  playersSubTabOnline: string;
  playersSubTabWhitelist: string;
  playersSubTabOps: string;
  playersSubTabBanned: string;
  playersSubTabKnown: string;
  playersSearchPlaceholder: string;
  playersRefresh: string;
  playersAddPlaceholder: string;
  playersAddWhitelist: string;
  playersAddOp: string;
  playersBanButton: string;
  playersWhitelistActive: string;
  playersWhitelistInactive: string;
  playersBadgeOnline: string;
  playersBadgeOffline: string;
  playersBadgeOp: (level: number) => string;
  playersBadgeWhitelisted: string;
  playersBadgeBanned: string;
  playersActionKick: string;
  playersActionBan: string;
  playersActionUnban: string;
  playersActionOp: string;
  playersActionDeop: string;
  playersActionWlAdd: string;
  playersActionWlRemove: string;
  playersActionGamemode: string;
  playersActionMessage: string;
  playersActionTeleport: string;
  playersGmSurvival: string;
  playersGmCreative: string;
  playersGmAdventure: string;
  playersGmSpectator: string;
  playersPromptReason: (action: string, name: string) => string;
  playersPromptMessage: (name: string) => string;
  playersEmptySection: string;
  playersBannedReasonLabel: (reason: string) => string;
  playersBannedByLabel: (source: string) => string;
  playersOfflineHint: string;
  playersToastDone: (action: string, name: string) => string;
  playersToastLoadError: (err: string) => string;
  playersNoOtherOnline: string;
  playersSelectTarget: string;
  playersConfirmKick: (name: string) => string;
  playersConfirmBan: (name: string) => string;
  playersSend: string;
  playersCancel: string;
  playersReasonPlaceholder: string;
  playersMessagePlaceholder: string;
  playersKickAskBan: string;
  playersKickConfirmBan: string;
  playersKickOnly: string;
  modConfigTitle: (name: string) => string;
  closeModConfig: string;
  logFilterAria: string;
  filterAll: string;
  filterWarn: string;
  filterError: string;
  filterChat: string;
  clearLogs: string;
  logsEmptyOffline: string;
  logsEmptyFiltered: string;
  consolePlaceholder: string;
  send: string;
  // Mods sidebar
  modsAvailable: string;
  modsFilterPlaceholder: string;
  noResults: string;
  modInactive: string;
  modEnable: (name: string) => string;
  modDisable: (name: string) => string;
  modOpenModrinth: (name: string) => string;
  modDisabledTooltip: string;
  modSidesTooltip: (client: string, server: string) => string;
  modrinthTooltip: string;
  modrinthSyncing: string;
  modrinthResync: string;
  modrinthSync: string;
  // Shared editor strings
  viewModeAria: string;
  viewForm: string;
  viewRaw: string;
  filterOptionsAll: string;
  filterOptionsModified: (count: number) => string;
  filterOptionsAdvanced: string;
  noMatchingKeys: string;
  noMatchingOptions: string;
  revertVisible: string;
  revertTo: (orig: string) => string;
  apply: string;
  applyToForm: string;
  boolYes: string;
  boolNo: string;
  discard: string;
  save: string;
  saveAndRestart: string;
  restartRequired: string;
  noPendingChanges: string;
  pendingChanges: (count: number) => string;
  pendingRawChanges: string;
  // Properties editor
  propsFilterPlaceholder: string;
  propsLoading: string;
  propsSearchTitle: (query: string) => string;
  propsModifiedTitle: string;
  propsAdvancedTitle: (cat: string) => string;
  propsOtherCategory: string;
  propsInvalidError: string;
  propsSaved: string;
  propsSavedRestarting: string;
  propsRawApplied: string;
  propsVisibleReverted: string;
  propsLoadError: (err: string) => string;
  propsSaveError: (err: string) => string;
  // JVM / RAM editor
  jvmSectionTitle: string;
  jvmRamLabel: string;
  jvmMinLabel: string;
  jvmMaxLabel: string;
  jvmHighRamWarn: (freeGb: string) => string;
  jvmLowRamWarn: string;
  jvmPresetsLabel: string;
  jvmPresetCustom: string;
  jvmOptionalFlagsLabel: string;
  jvmManualArgsLabel: string;
  jvmManualArgsPlaceholder: string;
  jvmPresets: {
    aikar: { label: string; desc: string };
    zgc: { label: string; desc: string };
    minimal: { label: string; desc: string };
  };
  jvmFlags: Record<string, { label: string; desc: string }>;
  jvmSaved: string;
  jvmSavedRestarting: string;
  jvmLoadError: (err: string) => string;
  jvmInvalidError: string;
  jvmRawApplied: string;
  // Gamerules
  gameRulesSectionTitle: string;
  gameRulesSaved: string;
  gameRulesAppliedLive: string;
  gameRulesLoadError: (err: string) => string;
  gameRulesInvalidError: string;
  gameRulesEmpty: string;
  // Mod config editor
  modCfgDiscovering: (name: string) => string;
  modCfgNoneFound: (name: string) => string;
  modCfgFileLabel: (fileName: string) => string;
  modCfgFilesAria: string;
  modCfgFilterAria: string;
  modCfgFilterPlaceholder: string;
  modCfgAllWithCount: (count: number) => string;
  modCfgLoadingFile: string;
  modCfgParseError: (err: string) => string;
  modCfgRawOnlyTitle: string;
  modCfgFormTitle: string;
  modCfgInvalidNumber: string;
  modCfgSaved: (fileName: string) => string;
  modCfgSavedRestarting: (fileName: string) => string;
  modCfgDiscoverError: (err: string) => string;
  modCfgReadError: (err: string) => string;
  modCfgSyntaxError: (err: string) => string;
  modCfgDiscardConfirm: string;
  // Confirms & toasts
  confirmDiscardView: string;
  confirmCloseModTab: string;
  confirmCloseRunning: string;
  confirmCloseBackupBusy: string;
  confirmCloseRunningAndBackup: string;
  confirmForceKill: string;
  toastStoppingBeforeExit: string;
  toastWaitingBackupBeforeExit: string;
  toastForceKilled: string;
  toastCopied: (val: string) => string;
  toastCopyFailed: string;
  toastLoadStateError: (err: string) => string;
  toastModrinthSynced: (matched: number, total: number) => string;
  toastModToggled: (name: string, enabled: boolean, needsRestart: boolean) => string;
  toastRefreshed: (count: number) => string;
  toastChangesDiscarded: string;
  toastErrorPrefix: (err: string) => string;
  // Backups
  backupsSubList: string;
  backupsSubAuto: string;
  backupsCreateLabelPlaceholder: string;
  backupsIncludeConfigs: string;
  backupsCreateNow: string;
  backupsCreating: string;
  backupsOpenFolder: string;
  backupsRefresh: string;
  backupsTotalLabel: (count: number, size: string) => string;
  backupsWorldLabel: (name: string) => string;
  backupsEmpty: string;
  backupsKindManual: string;
  backupsKindAuto: string;
  backupsKindOnStop: string;
  backupsKindPreRestart: string;
  backupsKindPreRestore: string;
  backupsBadgeConfigs: string;
  backupsPin: string;
  backupsUnpin: string;
  backupsRestore: string;
  backupsDelete: string;
  backupsRestoreOfflineHint: string;
  backupsConfirmDelete: (name: string) => string;
  backupsConfirmRestore: (name: string) => string;
  backupsAutoEnabled: string;
  backupsAutoEnabledDesc: string;
  backupsIntervalLabel: string;
  backupsIntervalHint: string;
  backupsOnlyActive: string;
  backupsOnlyActiveDesc: string;
  backupsOnStop: string;
  backupsOnStopDesc: string;
  backupsOnRestart: string;
  backupsOnRestartDesc: string;
  backupsMaxCountLabel: string;
  backupsMaxCountHint: string;
  backupsMaxSizeLabel: string;
  backupsMaxSizeHint: string;
  backupsUnlimited: string;
  backupsDefaultConfigs: string;
  backupsDefaultConfigsDesc: string;
  backupsCustomDirLabel: string;
  backupsCustomDirPlaceholder: string;
  backupsSaveSettings: string;
  backupsSettingsSaved: string;
  backupsCreatedToast: (name: string) => string;
  backupsDeletedToast: string;
  backupsRestoredToast: (name: string) => string;
  backupsLoadError: (err: string) => string;
  backupsPinnedToast: string;
  backupsUnpinnedToast: string;
}

const ES: AppMessages = {
  stateOnline: "En línea",
  stateStarting: "Iniciando...",
  stateStopping: "Deteniendo...",
  stateRestarting: "Reiniciando...",
  stateOffline: "Apagado",
  ramStopped: "Detenido",
  ramCritical: "Crítico",
  ramHigh: "Carga alta",
  ramStable: "Estable",
  sync: "Sincronizar",
  syncTitle: "Refrescar mods y propiedades",
  themeDark: "Oscuro",
  themeLight: "Papel cálido",
  themeToggleTitle: "Cambiar entre tema Oscuro y Papel cálido",
  minimize: "Minimizar",
  maximize: "Maximizar",
  restore: "Restaurar",
  close: "Cerrar",
  loading: "Cargando...",
  usage: "USO",
  players: "JUGADORES",
  playersOffline: "Servidor apagado",
  playersEmpty: "Sin jugadores conectados",
  start: "INICIAR",
  stop: "DETENER",
  restart: "REINICIAR",
  forceKill: "FORZAR",
  forceKillTitle: "Forzar cierre inmediato del proceso Java",
  uptime: "Tiempo activo",
  local: "LOCAL",
  net: "RED",
  status: "ESTADO",
  port: "PUERTO",
  copyLocalTitle: "Copiar dirección local",
  copyPublicTitle: "Copiar IP pública",
  publicIpFailedTitle: "No se pudo obtener la IP pública · Clic para reintentar",
  publicIpLoadingTitle: "Obteniendo IP pública...",
  publicIpUnavailable: "No disponible",
  publicIpLoading: "Buscando...",
  copyPortTitle: "Copiar puerto",
  panelAria: "Panel central",
  tabConsole: "Consola",
  tabPlayers: "Jugadores",
  tabProperties: "Propiedades",
  tabBackups: "Backups",
  managePlayersTitle: "Gestionar jugadores",
  playersSubTabOnline: "En línea",
  playersSubTabWhitelist: "Whitelist",
  playersSubTabOps: "OPs",
  playersSubTabBanned: "Baneados",
  playersSubTabKnown: "Historial",
  playersSearchPlaceholder: "Filtrar jugadores...",
  playersRefresh: "Actualizar",
  playersAddPlaceholder: "Nombre de jugador...",
  playersAddWhitelist: "Añadir a whitelist",
  playersAddOp: "Dar OP",
  playersBanButton: "Banear",
  playersWhitelistActive: "Whitelist activa",
  playersWhitelistInactive: "Whitelist inactiva",
  playersBadgeOnline: "ONLINE",
  playersBadgeOffline: "OFFLINE",
  playersBadgeOp: (level) => `OP L${level}`,
  playersBadgeWhitelisted: "WHITELIST",
  playersBadgeBanned: "BANEADO",
  playersActionKick: "Expulsar",
  playersActionBan: "Banear",
  playersActionUnban: "Desbanear",
  playersActionOp: "Dar OP",
  playersActionDeop: "Quitar OP",
  playersActionWlAdd: "Whitelist +",
  playersActionWlRemove: "Whitelist -",
  playersActionGamemode: "Modo",
  playersActionMessage: "Susurro",
  playersActionTeleport: "TP a",
  playersGmSurvival: "Supervivencia",
  playersGmCreative: "Creativo",
  playersGmAdventure: "Aventura",
  playersGmSpectator: "Espectador",
  playersPromptReason: (action, name) => `Motivo para ${action} a ${name} (opcional)`,
  playersPromptMessage: (name) => `Mensaje privado para ${name}`,
  playersEmptySection: "No hay jugadores en esta lista.",
  playersBannedReasonLabel: (reason) => `Motivo: ${reason}`,
  playersBannedByLabel: (source) => `Por: ${source}`,
  playersOfflineHint: "Servidor apagado: puedes gestionar whitelist, OPs y desbaneos desde los archivos JSON (si el jugador está en usercache.json).",
  playersToastDone: (action, name) => `${action}: ${name}`,
  playersToastLoadError: (err) => `Error cargando jugadores: ${err}`,
  playersNoOtherOnline: "No hay otros jugadores en línea",
  playersSelectTarget: "Destino...",
  playersConfirmKick: (name) => `¿Expulsar a ${name}?`,
  playersConfirmBan: (name) => `¿Banear a ${name}?`,
  playersSend: "Enviar",
  playersCancel: "Cancelar",
  playersReasonPlaceholder: "Motivo (opcional)...",
  playersMessagePlaceholder: "Escribe un mensaje privado...",
  playersKickAskBan: "¿Quieres añadirlo a la lista de baneados?",
  playersKickConfirmBan: "Sí, banear",
  playersKickOnly: "Solo kick",
  modConfigTitle: (name) => `Configuración de ${name}`,
  closeModConfig: "Cerrar configuración del mod",
  logFilterAria: "Filtro de registros",
  filterAll: "Todo",
  filterWarn: "Aviso",
  filterError: "Error",
  filterChat: "Chat",
  clearLogs: "Limpiar",
  logsEmptyOffline: "Pulsa INICIAR para arrancar el servidor y ver los registros en vivo.",
  logsEmptyFiltered: "Sin entradas para este filtro.",
  consolePlaceholder: "Escribe un comando o mensaje... (ej: /list, /say hola, /tps)",
  send: "Enviar",
  modsAvailable: "MODS DISPONIBLES",
  modsFilterPlaceholder: "Filtrar mods...",
  noResults: "Sin resultados",
  modInactive: "INACTIVO",
  modEnable: (name) => `Activar ${name}`,
  modDisable: (name) => `Desactivar ${name}`,
  modOpenModrinth: (name) => `Abrir ${name} en Modrinth`,
  modDisabledTooltip: "Estado: Desactivado (.jar.disabled)",
  modSidesTooltip: (client, server) => `Cliente: ${client} · Servidor: ${server}`,
  modrinthTooltip: "Mods identificados en Modrinth mediante SHA-1",
  modrinthSyncing: "SINCRONIZANDO...",
  modrinthResync: "RESINCRONIZAR MODRINTH",
  modrinthSync: "SINCRONIZAR CON MODRINTH",
  viewModeAria: "Modo de vista",
  viewForm: "Formulario",
  viewRaw: "Texto",
  filterOptionsAll: "Todas",
  filterOptionsModified: (count) => `Modificadas (${count})`,
  filterOptionsAdvanced: "Avanzadas",
  noMatchingKeys: "No hay claves que coincidan con este filtro.",
  noMatchingOptions: "No hay opciones que coincidan con este filtro.",
  revertVisible: "Revertir visibles",
  revertTo: (orig) => `Revertir a "${orig}"`,
  apply: "Aplicar",
  applyToForm: "Aplicar a formulario",
  boolYes: "Sí",
  boolNo: "No",
  discard: "Descartar",
  save: "Guardar",
  saveAndRestart: "Guardar y reiniciar",
  restartRequired: "Requiere reinicio",
  noPendingChanges: "Sin cambios pendientes",
  pendingChanges: (count) =>
    `${count} ${count === 1 ? "cambio pendiente" : "cambios pendientes"}`,
  pendingRawChanges: "Cambios pendientes en modo texto",
  propsFilterPlaceholder: "Filtrar por clave, valor o descripción...",
  propsLoading: "Cargando server.properties...",
  propsSearchTitle: (q) => `Resultados para "${q}"`,
  propsModifiedTitle: "Claves modificadas",
  propsAdvancedTitle: (cat) => `${cat} · Avanzadas`,
  propsOtherCategory: "Otros",
  propsInvalidError: "Corrige los valores inválidos antes de guardar",
  propsSaved: "server.properties guardado",
  propsSavedRestarting: "Propiedades guardadas. Reiniciando...",
  propsRawApplied: "Cambios del texto aplicados",
  propsVisibleReverted: "Claves visibles revertidas",
  propsLoadError: (err) => `Error cargando propiedades: ${err}`,
  propsSaveError: (err) => `Error al guardar: ${err}`,
  jvmSectionTitle: "Memoria y argumentos JVM (user_jvm_args.txt)",
  jvmRamLabel: "Memoria RAM",
  jvmMinLabel: "Mínimo (-Xms)",
  jvmMaxLabel: "Máximo (-Xmx)",
  jvmHighRamWarn: (freeGb) => `~${freeGb} GB libres para el sistema`,
  jvmLowRamWarn: "Menos de 2 GB puede causar fallos con mods",
  jvmPresetsLabel: "Perfiles GC",
  jvmPresetCustom: "Personalizado",
  jvmOptionalFlagsLabel: "Opciones",
  jvmManualArgsLabel: "Argumentos",
  jvmManualArgsPlaceholder: "-XX:+UseG1GC\n-Dfile.encoding=UTF-8",
  jvmPresets: {
    aikar: {
      label: "Aikar's G1GC",
      desc: "Flags optimizados estándar para servidores de Minecraft con mods.",
    },
    zgc: {
      label: "ZGC Generacional",
      desc: "Pausas mínimas para Java 21+ y servidores con bastante RAM.",
    },
    minimal: {
      label: "Mínimo",
      desc: "Sin flags de GC extra; usa los valores por defecto de Java.",
    },
  },
  jvmFlags: {
    "-XX:+AlwaysPreTouch": {
      label: "Preasignar memoria",
      desc: "Reserva el heap al arrancar para evitar tirones en juego.",
    },
    "-XX:+DisableExplicitGC": {
      label: "Ignorar GC explícito",
      desc: "Evita que un mod fuerce pausas con System.gc().",
    },
    "-XX:+PerfDisableSharedMem": {
      label: "Sin memoria compartida GC",
      desc: "Evita microcortes por escritura en disco durante el GC.",
    },
    "-XX:+UseStringDeduplication": {
      label: "Deduplicar cadenas",
      desc: "Ahorra RAM deduplicando texto repetido (solo G1GC).",
    },
    "-Dfile.encoding=UTF-8": {
      label: "Forzar UTF-8",
      desc: "Asegura acentos y símbolos correctos en logs y chat.",
    },
    "-Dlog4j2.formatMsgNoLookups=true": {
      label: "Protección Log4j",
      desc: "Desactiva lookups en los mensajes de registro.",
    },
  },
  jvmSaved: "user_jvm_args.txt guardado",
  jvmSavedRestarting: "Argumentos JVM guardados. Reiniciando...",
  jvmLoadError: (err) => `Error cargando user_jvm_args.txt: ${err}`,
  jvmInvalidError: "La RAM mínima no puede superar la máxima",
  jvmRawApplied: "Cambios de user_jvm_args.txt aplicados",
  gameRulesSectionTitle: "Gamerules (game_rules.dat)",
  gameRulesSaved: "Gamerules guardadas",
  gameRulesAppliedLive: "Gamerules aplicadas en vivo",
  gameRulesLoadError: (err) => `Error cargando gamerules: ${err}`,
  gameRulesInvalidError: "Hay gamerules con valores enteros inválidos",
  gameRulesEmpty: "Sin gamerules coincidentes.",
  modCfgDiscovering: (name) => `Buscando archivos de configuración para ${name}...`,
  modCfgNoneFound: (name) => `No se encontraron archivos de configuración para ${name} en`,
  modCfgFileLabel: (fileName) => `Archivo: ${fileName}`,
  modCfgFilesAria: "Archivos de configuración",
  modCfgFilterAria: "Filtro de opciones",
  modCfgFilterPlaceholder: "Filtrar por clave, sección, valor o comentario...",
  modCfgAllWithCount: (count) => `Todas (${count})`,
  modCfgLoadingFile: "Cargando archivo...",
  modCfgParseError: (err) =>
    `Error parseando archivo: ${err}. Cambia a Texto para editarlo.`,
  modCfgRawOnlyTitle: "Formato solo editable en modo texto",
  modCfgFormTitle: "Vista de formulario",
  modCfgInvalidNumber: "Debe ser un número válido",
  modCfgSaved: (fileName) => `${fileName} guardado`,
  modCfgSavedRestarting: (fileName) => `${fileName} guardado. Reiniciando...`,
  modCfgDiscoverError: (err) => `Error buscando configs: ${err}`,
  modCfgReadError: (err) => `Error leyendo archivo: ${err}`,
  modCfgSyntaxError: (err) => `Error de sintaxis: ${err}`,
  modCfgDiscardConfirm:
    "Tienes cambios sin guardar en este archivo. ¿Descartarlos y abrir el otro archivo?",
  confirmDiscardView:
    "Tienes cambios sin guardar. ¿Descartarlos y cambiar de vista?",
  confirmCloseModTab:
    "Tienes cambios sin guardar. ¿Descartarlos y cerrar la configuración del mod?",
  confirmCloseRunning:
    "El servidor de Minecraft sigue en ejecución.\n\n¿Deseas enviar 'stop' para guardar el mundo y cerrar la aplicación?",
  confirmCloseBackupBusy:
    "Hay una operación de backup en curso.\n\n¿Deseas esperar a que termine antes de cerrar la aplicación?",
  confirmCloseRunningAndBackup:
    "El servidor sigue en ejecución y hay un backup en curso.\n\n¿Deseas detener el servidor, esperar al backup y cerrar la aplicación?",
  confirmForceKill:
    "¿Forzar el cierre inmediato del proceso Java? Esto no guarda el mundo y solo debería usarse si el servidor está colgado.",
  toastStoppingBeforeExit: "Deteniendo servidor antes de cerrar...",
  toastWaitingBackupBeforeExit: "Esperando a que termine el backup antes de cerrar...",
  toastForceKilled: "Proceso terminado forzosamente",
  toastCopied: (val) => `Copiado: ${val}`,
  toastCopyFailed: "No se pudo copiar",
  toastLoadStateError: (err) => `Error cargando estado: ${err}`,
  toastModrinthSynced: (matched, total) =>
    `Modrinth: ${matched}/${total} mods enlazados`,
  toastModToggled: (name, enabled, needsRestart) =>
    `${name} ${enabled ? "activado" : "desactivado"}${needsRestart ? " · Reinicia para aplicar" : ""}`,
  toastRefreshed: (count) => `Actualizado: ${count} mods`,
  toastChangesDiscarded: "Cambios descartados",
  toastErrorPrefix: (err) => `Error: ${err}`,
  backupsSubList: "Copias",
  backupsSubAuto: "Automático",
  backupsCreateLabelPlaceholder: "Etiqueta opcional (ej. antes-de-boss)",
  backupsIncludeConfigs: "Incluir configs",
  backupsCreateNow: "Crear copia ahora",
  backupsCreating: "Creando...",
  backupsOpenFolder: "Abrir carpeta",
  backupsRefresh: "Actualizar",
  backupsTotalLabel: (count, size) => `${count} copia${count === 1 ? "" : "s"} · ${size}`,
  backupsWorldLabel: (name) => `Mundo: ${name}`,
  backupsEmpty: "Todavía no hay copias de seguridad.",
  backupsKindManual: "Manual",
  backupsKindAuto: "Auto",
  backupsKindOnStop: "Al parar",
  backupsKindPreRestart: "Pre-reinicio",
  backupsKindPreRestore: "Pre-restauración",
  backupsBadgeConfigs: "+Configs",
  backupsPin: "Fijar (proteger de rotación)",
  backupsUnpin: "Desfijar",
  backupsRestore: "Restaurar",
  backupsDelete: "Eliminar",
  backupsRestoreOfflineHint: "Detén el servidor para restaurar una copia.",
  backupsConfirmDelete: (name) => `¿Eliminar permanentemente la copia '${name}'?`,
  backupsConfirmRestore: (name) =>
    `¿Restaurar el mundo desde '${name}'?\n\nSe creará una copia de seguridad automática del mundo actual antes de restaurar.`,
  backupsAutoEnabled: "Activar backups automáticos",
  backupsAutoEnabledDesc: "Crea copias periódicas mientras el servidor está en línea.",
  backupsIntervalLabel: "Intervalo (minutos)",
  backupsIntervalHint: "Entre 5 y 1440 minutos.",
  backupsOnlyActive: "Solo si hay actividad",
  backupsOnlyActiveDesc: "Omite copias si no hay jugadores online ni cambios desde la última copia.",
  backupsOnStop: "Backup al parar el servidor",
  backupsOnStopDesc: "Guarda una copia al detener el servidor limpiamente.",
  backupsOnRestart: "Backup antes de reiniciar",
  backupsOnRestartDesc: "Guarda una copia tras cerrar el servidor antes de volver a arrancarlo.",
  backupsMaxCountLabel: "Máximo de copias",
  backupsMaxCountHint: "0 = no se guardarán copias automáticas. Las fijadas no se eliminan.",
  backupsMaxSizeLabel: "Límite total (GB)",
  backupsMaxSizeHint: "0 = límite de 0 GB. Respeta las copias fijadas.",
  backupsUnlimited: "Sin límite",
  backupsDefaultConfigs: "Incluir configuraciones por defecto",
  backupsDefaultConfigsDesc: "Incluye server.properties, ops/whitelist/bans y la carpeta config/.",
  backupsCustomDirLabel: "Carpeta de destino personalizada",
  backupsCustomDirPlaceholder: "Por defecto: <servidor>/backups",
  backupsSaveSettings: "Guardar configuración",
  backupsSettingsSaved: "Configuración de backups guardada",
  backupsCreatedToast: (name) => `Copia creada: ${name}`,
  backupsDeletedToast: "Copia eliminada",
  backupsRestoredToast: (name) => `Mundo restaurado desde ${name}`,
  backupsLoadError: (err) => `Error cargando backups: ${err}`,
  backupsPinnedToast: "Copia fijada (protegida de rotación)",
  backupsUnpinnedToast: "Copia desfijada",
};

const EN: AppMessages = {
  stateOnline: "Online",
  stateStarting: "Starting...",
  stateStopping: "Stopping...",
  stateRestarting: "Restarting...",
  stateOffline: "Offline",
  ramStopped: "Stopped",
  ramCritical: "Critical",
  ramHigh: "High load",
  ramStable: "Stable",
  sync: "Sync",
  syncTitle: "Refresh mods and properties",
  themeDark: "Dark",
  themeLight: "Warm Paper",
  themeToggleTitle: "Switch between Dark and Warm Paper theme",
  minimize: "Minimize",
  maximize: "Maximize",
  restore: "Restore",
  close: "Close",
  loading: "Loading...",
  usage: "USAGE",
  players: "PLAYERS",
  playersOffline: "Server offline",
  playersEmpty: "No players online",
  start: "START",
  stop: "STOP",
  restart: "RESTART",
  forceKill: "KILL",
  forceKillTitle: "Force close the Java process immediately",
  uptime: "Uptime",
  local: "LOCAL",
  net: "NET",
  status: "STATUS",
  port: "PORT",
  copyLocalTitle: "Copy local address",
  copyPublicTitle: "Copy public IP",
  publicIpFailedTitle: "Could not fetch public IP · Click to retry",
  publicIpLoadingTitle: "Fetching public IP...",
  publicIpUnavailable: "Unavailable",
  publicIpLoading: "Looking up...",
  copyPortTitle: "Copy port",
  panelAria: "Center panel",
  tabConsole: "Console",
  tabPlayers: "Players",
  tabProperties: "Properties",
  tabBackups: "Backups",
  managePlayersTitle: "Manage players",
  playersSubTabOnline: "Online",
  playersSubTabWhitelist: "Whitelist",
  playersSubTabOps: "OPs",
  playersSubTabBanned: "Banned",
  playersSubTabKnown: "History",
  playersSearchPlaceholder: "Filter players...",
  playersRefresh: "Refresh",
  playersAddPlaceholder: "Player name...",
  playersAddWhitelist: "Add to whitelist",
  playersAddOp: "Grant OP",
  playersBanButton: "Ban",
  playersWhitelistActive: "Whitelist on",
  playersWhitelistInactive: "Whitelist off",
  playersBadgeOnline: "ONLINE",
  playersBadgeOffline: "OFFLINE",
  playersBadgeOp: (level) => `OP L${level}`,
  playersBadgeWhitelisted: "WHITELIST",
  playersBadgeBanned: "BANNED",
  playersActionKick: "Kick",
  playersActionBan: "Ban",
  playersActionUnban: "Unban",
  playersActionOp: "Op",
  playersActionDeop: "De-op",
  playersActionWlAdd: "WL +",
  playersActionWlRemove: "WL -",
  playersActionGamemode: "Mode",
  playersActionMessage: "Tell",
  playersActionTeleport: "TP to",
  playersGmSurvival: "Survival",
  playersGmCreative: "Creative",
  playersGmAdventure: "Adventure",
  playersGmSpectator: "Spectator",
  playersPromptReason: (action, name) => `Reason to ${action} ${name} (optional)`,
  playersPromptMessage: (name) => `Private message to ${name}`,
  playersEmptySection: "No players in this list.",
  playersBannedReasonLabel: (reason) => `Reason: ${reason}`,
  playersBannedByLabel: (source) => `By: ${source}`,
  playersOfflineHint: "Server offline: you can manage whitelist, OPs, and unbans via JSON files (for players in usercache.json).",
  playersToastDone: (action, name) => `${action}: ${name}`,
  playersToastLoadError: (err) => `Error loading players: ${err}`,
  playersNoOtherOnline: "No other players online",
  playersSelectTarget: "Target...",
  playersConfirmKick: (name) => `Kick ${name}?`,
  playersConfirmBan: (name) => `Ban ${name}?`,
  playersSend: "Send",
  playersCancel: "Cancel",
  playersReasonPlaceholder: "Reason (optional)...",
  playersMessagePlaceholder: "Write a private message...",
  playersKickAskBan: "Do you want to add them to the ban list?",
  playersKickConfirmBan: "Yes, ban",
  playersKickOnly: "Kick only",
  modConfigTitle: (name) => `${name} config`,
  closeModConfig: "Close mod config",
  logFilterAria: "Log filter",
  filterAll: "All",
  filterWarn: "Warn",
  filterError: "Error",
  filterChat: "Chat",
  clearLogs: "Clear",
  logsEmptyOffline: "Press START to launch the server and view live logs.",
  logsEmptyFiltered: "No entries for this filter.",
  consolePlaceholder: "Type a command or chat message... (e.g. /list, /say hi, /tps)",
  send: "Send",
  modsAvailable: "MODS AVAILABLE",
  modsFilterPlaceholder: "Filter mods...",
  noResults: "No results",
  modInactive: "OFF",
  modEnable: (name) => `Enable ${name}`,
  modDisable: (name) => `Disable ${name}`,
  modOpenModrinth: (name) => `Open ${name} on Modrinth`,
  modDisabledTooltip: "Status: Disabled (.jar.disabled)",
  modSidesTooltip: (client, server) => `Client: ${client} · Server: ${server}`,
  modrinthTooltip: "Mods matched on Modrinth via SHA-1",
  modrinthSyncing: "SYNCING...",
  modrinthResync: "RESYNC MODRINTH",
  modrinthSync: "SYNC WITH MODRINTH",
  viewModeAria: "View mode",
  viewForm: "Form",
  viewRaw: "Raw",
  filterOptionsAll: "All",
  filterOptionsModified: (count) => `Modified (${count})`,
  filterOptionsAdvanced: "Advanced",
  noMatchingKeys: "No keys match this filter.",
  noMatchingOptions: "No options match this filter.",
  revertVisible: "Revert visible",
  revertTo: (orig) => `Revert to "${orig}"`,
  apply: "Apply",
  applyToForm: "Apply to form",
  boolYes: "Yes",
  boolNo: "No",
  discard: "Discard",
  save: "Save",
  saveAndRestart: "Save & restart",
  restartRequired: "Restart required",
  noPendingChanges: "No pending changes",
  pendingChanges: (count) =>
    `${count} ${count === 1 ? "pending change" : "pending changes"}`,
  pendingRawChanges: "Pending changes in raw mode",
  propsFilterPlaceholder: "Filter by key, value, or description...",
  propsLoading: "Loading server.properties...",
  propsSearchTitle: (q) => `Results for "${q}"`,
  propsModifiedTitle: "Modified keys",
  propsAdvancedTitle: (cat) => `${cat} · Advanced`,
  propsOtherCategory: "Other",
  propsInvalidError: "Fix invalid values before saving",
  propsSaved: "server.properties saved",
  propsSavedRestarting: "Properties saved. Restarting...",
  propsRawApplied: "Raw changes applied",
  propsVisibleReverted: "Visible keys reverted",
  propsLoadError: (err) => `Error loading properties: ${err}`,
  propsSaveError: (err) => `Error saving: ${err}`,
  jvmSectionTitle: "Memory & JVM arguments (user_jvm_args.txt)",
  jvmRamLabel: "RAM",
  jvmMinLabel: "Minimum (-Xms)",
  jvmMaxLabel: "Maximum (-Xmx)",
  jvmHighRamWarn: (freeGb) => `~${freeGb} GB free for system`,
  jvmLowRamWarn: "Under 2 GB may crash with mods",
  jvmPresetsLabel: "GC presets",
  jvmPresetCustom: "Custom",
  jvmOptionalFlagsLabel: "Options",
  jvmManualArgsLabel: "Arguments",
  jvmManualArgsPlaceholder: "-XX:+UseG1GC\n-Dfile.encoding=UTF-8",
  jvmPresets: {
    aikar: {
      label: "Aikar's G1GC",
      desc: "Standard tuned flags for modded Minecraft servers.",
    },
    zgc: {
      label: "ZGC Generational",
      desc: "Low-latency collector for Java 21+ and higher RAM.",
    },
    minimal: {
      label: "Minimal",
      desc: "No extra GC flags; lets Java pick defaults.",
    },
  },
  jvmFlags: {
    "-XX:+AlwaysPreTouch": {
      label: "Pre-allocate memory",
      desc: "Reserves heap at startup to avoid runtime spikes.",
    },
    "-XX:+DisableExplicitGC": {
      label: "Disable explicit GC",
      desc: "Ignores manual System.gc() calls from mods.",
    },
    "-XX:+PerfDisableSharedMem": {
      label: "Disable GC shared mem",
      desc: "Avoids pauses caused by disk I/O during GC.",
    },
    "-XX:+UseStringDeduplication": {
      label: "String deduplication",
      desc: "Reduces memory used by duplicate strings (G1GC).",
    },
    "-Dfile.encoding=UTF-8": {
      label: "Force UTF-8",
      desc: "Ensures consistent character encoding in logs and chat.",
    },
    "-Dlog4j2.formatMsgNoLookups=true": {
      label: "Log4j hardening",
      desc: "Blocks message lookup expansion in logs.",
    },
  },
  jvmSaved: "user_jvm_args.txt saved",
  jvmSavedRestarting: "JVM arguments saved. Restarting...",
  jvmLoadError: (err) => `Error loading user_jvm_args.txt: ${err}`,
  jvmInvalidError: "Minimum RAM cannot exceed maximum RAM",
  jvmRawApplied: "user_jvm_args.txt changes applied",
  gameRulesSectionTitle: "Gamerules (game_rules.dat)",
  gameRulesSaved: "Gamerules saved",
  gameRulesAppliedLive: "Gamerules applied live",
  gameRulesLoadError: (err) => `Error loading gamerules: ${err}`,
  gameRulesInvalidError: "Some gamerules have invalid integer values",
  gameRulesEmpty: "No matching gamerules.",
  modCfgDiscovering: (name) => `Searching config files for ${name}...`,
  modCfgNoneFound: (name) => `No config files found for ${name} in`,
  modCfgFileLabel: (fileName) => `File: ${fileName}`,
  modCfgFilesAria: "Config files",
  modCfgFilterAria: "Option filter",
  modCfgFilterPlaceholder: "Filter by key, section, value, or comment...",
  modCfgAllWithCount: (count) => `All (${count})`,
  modCfgLoadingFile: "Loading file...",
  modCfgParseError: (err) =>
    `Error parsing file: ${err}. Switch to Raw to edit it.`,
  modCfgRawOnlyTitle: "Format only editable in raw mode",
  modCfgFormTitle: "Form view",
  modCfgInvalidNumber: "Must be a valid number",
  modCfgSaved: (fileName) => `${fileName} saved`,
  modCfgSavedRestarting: (fileName) => `${fileName} saved. Restarting...`,
  modCfgDiscoverError: (err) => `Error finding configs: ${err}`,
  modCfgReadError: (err) => `Error reading file: ${err}`,
  modCfgSyntaxError: (err) => `Syntax error: ${err}`,
  modCfgDiscardConfirm:
    "You have unsaved changes in this file. Discard them and open the other file?",
  confirmDiscardView:
    "You have unsaved changes. Discard them and switch views?",
  confirmCloseModTab:
    "You have unsaved changes. Discard them and close this mod config?",
  confirmCloseRunning:
    "The Minecraft server is still running.\n\nDo you want to send 'stop' to save the world and close the app?",
  confirmCloseBackupBusy:
    "A backup operation is currently in progress.\n\nDo you want to wait for it to finish before closing the app?",
  confirmCloseRunningAndBackup:
    "The server is still running and a backup is in progress.\n\nDo you want to stop the server, wait for the backup, and close the app?",
  confirmForceKill:
    "Force close the Java process immediately? This does not save the world and should only be used if the server is frozen.",
  toastStoppingBeforeExit: "Stopping server before exiting...",
  toastWaitingBackupBeforeExit: "Waiting for backup to finish before exiting...",
  toastForceKilled: "Process force closed",
  toastCopied: (val) => `Copied: ${val}`,
  toastCopyFailed: "Could not copy",
  toastLoadStateError: (err) => `Error loading state: ${err}`,
  toastModrinthSynced: (matched, total) =>
    `Modrinth: ${matched}/${total} mods matched`,
  toastModToggled: (name, enabled, needsRestart) =>
    `${name} ${enabled ? "enabled" : "disabled"}${needsRestart ? " · Restart to apply" : ""}`,
  toastRefreshed: (count) => `Refreshed: ${count} mods`,
  toastChangesDiscarded: "Changes discarded",
  toastErrorPrefix: (err) => `Error: ${err}`,
  backupsSubList: "Snapshots",
  backupsSubAuto: "Schedule",
  backupsCreateLabelPlaceholder: "Optional label (e.g. before-boss)",
  backupsIncludeConfigs: "Include configs",
  backupsCreateNow: "Create backup now",
  backupsCreating: "Creating...",
  backupsOpenFolder: "Open folder",
  backupsRefresh: "Refresh",
  backupsTotalLabel: (count, size) => `${count} backup${count === 1 ? "" : "s"} · ${size}`,
  backupsWorldLabel: (name) => `World: ${name}`,
  backupsEmpty: "No backups yet.",
  backupsKindManual: "Manual",
  backupsKindAuto: "Auto",
  backupsKindOnStop: "On stop",
  backupsKindPreRestart: "Pre-restart",
  backupsKindPreRestore: "Pre-restore",
  backupsBadgeConfigs: "+Configs",
  backupsPin: "Pin (protect from rotation)",
  backupsUnpin: "Unpin",
  backupsRestore: "Restore",
  backupsDelete: "Delete",
  backupsRestoreOfflineHint: "Stop the server before restoring a backup.",
  backupsConfirmDelete: (name) => `Permanently delete backup '${name}'?`,
  backupsConfirmRestore: (name) =>
    `Restore the world from '${name}'?\n\nA safety backup of the current world will be created first.`,
  backupsAutoEnabled: "Enable automatic backups",
  backupsAutoEnabledDesc: "Periodically backs up the world while the server is online.",
  backupsIntervalLabel: "Interval (minutes)",
  backupsIntervalHint: "Between 5 and 1440 minutes.",
  backupsOnlyActive: "Only when active",
  backupsOnlyActiveDesc: "Skip backups when no players are online or were active since last backup.",
  backupsOnStop: "Backup on server stop",
  backupsOnStopDesc: "Creates a backup after a graceful stop.",
  backupsOnRestart: "Backup before restart",
  backupsOnRestartDesc: "Creates a backup after stopping and before starting back up.",
  backupsMaxCountLabel: "Max backups",
  backupsMaxCountHint: "0 = no automatic backups will be kept. Pinned backups are never deleted.",
  backupsMaxSizeLabel: "Total size limit (GB)",
  backupsMaxSizeHint: "0 = 0 GB limit. Respects pinned backups.",
  backupsUnlimited: "Unlimited",
  backupsDefaultConfigs: "Include configs by default",
  backupsDefaultConfigsDesc: "Includes server.properties, ops/whitelist/bans, and config/ folder.",
  backupsCustomDirLabel: "Custom destination folder",
  backupsCustomDirPlaceholder: "Default: <server>/backups",
  backupsSaveSettings: "Save settings",
  backupsSettingsSaved: "Backup settings saved",
  backupsCreatedToast: (name) => `Backup created: ${name}`,
  backupsDeletedToast: "Backup deleted",
  backupsRestoredToast: (name) => `World restored from ${name}`,
  backupsLoadError: (err) => `Error loading backups: ${err}`,
  backupsPinnedToast: "Backup pinned (protected from rotation)",
  backupsUnpinnedToast: "Backup unpinned",
};

export const MESSAGES: Record<Locale, AppMessages> = { es: ES, en: EN };

export const SYSTEM_LOCALE: Locale = detectSystemLocale();
export const t: AppMessages = MESSAGES[SYSTEM_LOCALE];
