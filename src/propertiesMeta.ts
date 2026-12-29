import { SYSTEM_LOCALE } from "./i18n";

export type PropertyCategoryId =
  | "general"
  | "players"
  | "network"
  | "resource"
  | "admin"
  | "gamerules"
  | "jvm"
  | "other";

export type PropertyControlType =
  | "text"
  | "bool"
  | "select"
  | "range"
  | "number"
  | "port"
  | "secret";

export interface PropertyCategory {
  id: PropertyCategoryId;
  label: string;
}

export interface PropertyMeta {
  cat: PropertyCategoryId;
  label: string;
  desc: string;
  type: PropertyControlType;
  options?: string[];
  min?: number;
  max?: number;
  adv?: boolean;
  warnWhen?: string;
  warnText?: string;
}

const CATEGORY_LABELS_EN: Record<PropertyCategoryId, string> = {
  general: "General",
  players: "Players",
  network: "Network",
  resource: "Chat / Pack",
  admin: "RCON / API",
  gamerules: "Gamerules",
  jvm: "JVM / RAM",
  other: "Other",
};

const PROPERTY_CATEGORIES_ES: PropertyCategory[] = [
  { id: "general", label: "General" },
  { id: "players", label: "Jugadores" },
  { id: "network", label: "Red" },
  { id: "resource", label: "Chat / Pack" },
  { id: "admin", label: "RCON / API" },
  { id: "gamerules", label: "Gamerules" },
  { id: "jvm", label: "JVM / RAM" },
  { id: "other", label: "Otros" },
];

export const PROPERTY_CATEGORIES: PropertyCategory[] =
  SYSTEM_LOCALE === "en"
    ? PROPERTY_CATEGORIES_ES.map((c) => ({
        ...c,
        label: CATEGORY_LABELS_EN[c.id],
      }))
    : PROPERTY_CATEGORIES_ES;

export const PROPERTY_META: Record<string, PropertyMeta> = {
  // General
  motd: {
    cat: "general",
    label: "Mensaje del servidor (MOTD)",
    desc: "Texto bajo el nombre en la lista multijugador.",
    type: "text",
  },
  gamemode: {
    cat: "general",
    label: "Modo de juego",
    desc: "Modo por defecto para nuevos jugadores.",
    type: "select",
    options: ["survival", "creative", "adventure", "spectator"],
  },
  difficulty: {
    cat: "general",
    label: "Dificultad",
    desc: "Nivel de desafío global del mundo.",
    type: "select",
    options: ["peaceful", "easy", "normal", "hard"],
  },
  hardcore: {
    cat: "general",
    label: "Modo Hardcore",
    desc: "Al morir, el jugador pasa a espectador permanentemente.",
    type: "bool",
  },
  "force-gamemode": {
    cat: "general",
    label: "Forzar modo al entrar",
    desc: "Restablece al jugador al modo por defecto en cada conexión.",
    type: "bool",
    adv: true,
  },
  "level-name": {
    cat: "general",
    label: "Nombre del mundo",
    desc: "Carpeta donde se guarda el mundo principal.",
    type: "text",
  },
  "level-seed": {
    cat: "general",
    label: "Semilla (seed)",
    desc: "Semilla usada al generar un mundo nuevo.",
    type: "text",
  },
  "level-type": {
    cat: "general",
    label: "Tipo de mundo",
    desc: "Preset de generación del terreno.",
    type: "select",
    options: [
      "minecraft\\:normal",
      "minecraft\\:flat",
      "minecraft\\:large_biomes",
      "minecraft\\:amplified",
      "minecraft\\:single_biome_surface",
    ],
  },
  "generate-structures": {
    cat: "general",
    label: "Generar estructuras",
    desc: "Habilita aldeas, fortalezas, templos y estructuras de mods.",
    type: "bool",
  },
  "generator-settings": {
    cat: "general",
    label: "Ajustes de generador (JSON)",
    desc: "Configuración personalizada para mundos planos o especiales.",
    type: "text",
    adv: true,
  },
  "max-world-size": {
    cat: "general",
    label: "Tamaño máximo del mundo",
    desc: "Radio máximo del borde del mundo en bloques.",
    type: "number",
    min: 1,
    max: 29999984,
    adv: true,
  },
  "spawn-protection": {
    cat: "general",
    label: "Protección de spawn",
    desc: "Radio en bloques alrededor del spawn protegido para no-OP.",
    type: "range",
    min: 0,
    max: 64,
  },
  "initial-enabled-packs": {
    cat: "general",
    label: "Datapacks habilitados",
    desc: "Packs activos al crear el mundo (separados por coma).",
    type: "text",
    adv: true,
  },
  "initial-disabled-packs": {
    cat: "general",
    label: "Datapacks deshabilitados",
    desc: "Packs omitidos al crear el mundo (separados por coma).",
    type: "text",
    adv: true,
  },

  // Jugadores
  "max-players": {
    cat: "players",
    label: "Máximo de jugadores",
    desc: "Número máximo simultáneo permitido en el servidor.",
    type: "range",
    min: 1,
    max: 100,
  },
  "online-mode": {
    cat: "players",
    label: "Modo online (autenticación)",
    desc: "Verifica cuentas contra Mojang/Microsoft.",
    type: "bool",
    warnWhen: "false",
    warnText: "Desactivar expone el servidor a suplantación de nombres.",
  },
  "white-list": {
    cat: "players",
    label: "Activar whitelist",
    desc: "Solo pueden entrar jugadores en whitelist.json.",
    type: "bool",
  },
  "enforce-whitelist": {
    cat: "players",
    label: "Forzar whitelist en vivo",
    desc: "Expulsa al instante a quienes no estén en whitelist al recargar.",
    type: "bool",
    adv: true,
  },
  pvp: {
    cat: "players",
    label: "Combate PvP",
    desc: "Permite que los jugadores se hagan daño entre sí.",
    type: "bool",
  },
  "allow-flight": {
    cat: "players",
    label: "Permitir vuelo",
    desc: "Recomendado con mods para evitar kicks falsos.",
    type: "bool",
  },
  "enforce-secure-profile": {
    cat: "players",
    label: "Perfil seguro obligatorio",
    desc: "Exige clave pública firmada de Mojang para unirse.",
    type: "bool",
    adv: true,
  },
  "hide-online-players": {
    cat: "players",
    label: "Ocultar jugadores en ping",
    desc: "No envía la lista de conectados al hacer ping.",
    type: "bool",
    adv: true,
  },
  "prevent-proxy-connections": {
    cat: "players",
    label: "Bloquear conexiones proxy",
    desc: "Rechaza si la IP difiere de la usada en autenticación.",
    type: "bool",
    adv: true,
  },
  "player-idle-timeout": {
    cat: "players",
    label: "Timeout por inactividad (min)",
    desc: "0 desactiva la expulsión automática por AFK.",
    type: "number",
    min: 0,
    max: 1440,
  },
  "pause-when-empty-seconds": {
    cat: "players",
    label: "Pausar vacío (seg)",
    desc: "Pausa el tick tras N segundos sin jugadores (0 = no).",
    type: "number",
    min: 0,
    max: 3600,
  },
  "op-permission-level": {
    cat: "players",
    label: "Nivel de permiso OP",
    desc: "Privilegios por defecto para operadores.",
    type: "select",
    options: ["1", "2", "3", "4"],
    adv: true,
  },
  "function-permission-level": {
    cat: "players",
    label: "Nivel permiso funciones",
    desc: "Privilegios de ejecución para funciones de datapacks.",
    type: "select",
    options: ["1", "2", "3", "4"],
    adv: true,
  },
  "log-ips": {
    cat: "players",
    label: "Registrar IPs en logs",
    desc: "Muestra la IP del jugador al conectarse en consola.",
    type: "bool",
    adv: true,
  },
  "enable-code-of-conduct": {
    cat: "players",
    label: "Código de conducta",
    desc: "Muestra aceptación de reglas al entrar por primera vez.",
    type: "bool",
    adv: true,
  },

  // Red
  "server-ip": {
    cat: "network",
    label: "IP de escucha",
    desc: "Vacío para escuchar en todas las interfaces.",
    type: "text",
    adv: true,
  },
  "server-port": {
    cat: "network",
    label: "Puerto del servidor",
    desc: "Puerto TCP/UDP principal.",
    type: "port",
  },
  "accepts-transfers": {
    cat: "network",
    label: "Aceptar transferencias",
    desc: "Permite recibir jugadores redirigidos desde otro servidor.",
    type: "bool",
    adv: true,
  },
  "view-distance": {
    cat: "network",
    label: "Distancia de visión (chunks)",
    desc: "Chunks enviados al cliente en cada dirección.",
    type: "range",
    min: 2,
    max: 32,
  },
  "simulation-distance": {
    cat: "network",
    label: "Distancia de simulación",
    desc: "Chunks activos con mobs, cultivos y redstone.",
    type: "range",
    min: 2,
    max: 32,
  },
  "entity-broadcast-range-percentage": {
    cat: "network",
    label: "Rango de entidades (%)",
    desc: "Porcentaje respecto al valor base al enviar entidades.",
    type: "range",
    min: 10,
    max: 500,
    adv: true,
  },
  "network-compression-threshold": {
    cat: "network",
    label: "Umbral compresión (bytes)",
    desc: "Comprime paquetes mayores a este tamaño (-1 desactiva).",
    type: "number",
    min: -1,
    max: 65536,
    adv: true,
  },
  "max-tick-time": {
    cat: "network",
    label: "Max tick time (ms)",
    desc: "Watchdog cierra el server si un tick tarda más (-1 desactiva).",
    type: "number",
    min: -1,
    max: 600000,
    adv: true,
  },
  "max-chained-neighbor-updates": {
    cat: "network",
    label: "Max neighbor updates",
    desc: "Límite de actualizaciones encadenadas de bloques por tick.",
    type: "number",
    min: -1,
    max: 10000000,
    adv: true,
  },
  "region-file-compression": {
    cat: "network",
    label: "Compresión de regiones",
    desc: "Algoritmo usado al guardar archivos de chunks.",
    type: "select",
    options: ["deflate", "lz4", "none"],
    adv: true,
  },
  "sync-chunk-writes": {
    cat: "network",
    label: "Escritura síncrona de chunks",
    desc: "Más seguro ante cortes, pero reduce rendimiento de disco.",
    type: "bool",
    adv: true,
  },
  "use-native-transport": {
    cat: "network",
    label: "Transporte nativo",
    desc: "Optimiza el envío de paquetes en sistemas compatibles.",
    type: "bool",
    adv: true,
  },
  "rate-limit": {
    cat: "network",
    label: "Límite de paquetes (rate-limit)",
    desc: "Paquetes por segundo antes de expulsar (0 = ilimitado).",
    type: "number",
    min: 0,
    max: 10000,
    adv: true,
  },
  "enable-status": {
    cat: "network",
    label: "Responder a status/ping",
    desc: "Si se desactiva, aparece offline en la lista.",
    type: "bool",
    adv: true,
  },
  "status-heartbeat-interval": {
    cat: "network",
    label: "Intervalo heartbeat (seg)",
    desc: "Frecuencia de aviso a servicios de estado (0 = off).",
    type: "number",
    min: 0,
    max: 3600,
    adv: true,
  },

  // Chat / Pack
  "resource-pack": {
    cat: "resource",
    label: "URL de Resource Pack",
    desc: "Enlace directo .zip que se ofrece al conectar.",
    type: "text",
  },
  "resource-pack-id": {
    cat: "resource",
    label: "ID (UUID) del pack",
    desc: "Identificador opcional para caché del cliente.",
    type: "text",
    adv: true,
  },
  "resource-pack-prompt": {
    cat: "resource",
    label: "Mensaje del pack",
    desc: "Texto personalizado en el diálogo de descarga.",
    type: "text",
  },
  "resource-pack-sha1": {
    cat: "resource",
    label: "Hash SHA-1 del pack",
    desc: "Verifica integridad y mejora el cacheo local.",
    type: "text",
    adv: true,
  },
  "require-resource-pack": {
    cat: "resource",
    label: "Exigir Resource Pack",
    desc: "Desconecta al jugador si rechaza la descarga.",
    type: "bool",
  },
  "chat-spam-threshold-seconds": {
    cat: "resource",
    label: "Umbral spam chat (seg)",
    desc: "Tiempo de penalización para mensajes repetidos.",
    type: "number",
    min: 0,
    max: 300,
    adv: true,
  },
  "command-spam-threshold-seconds": {
    cat: "resource",
    label: "Umbral spam comandos (seg)",
    desc: "Control de frecuencia para comandos de jugadores.",
    type: "number",
    min: 0,
    max: 300,
    adv: true,
  },
  "text-filtering-config": {
    cat: "resource",
    label: "Configuración filtro texto",
    desc: "Configuración externa de filtrado de chat.",
    type: "text",
    adv: true,
  },
  "text-filtering-version": {
    cat: "resource",
    label: "Versión filtro texto",
    desc: "Versión del esquema de filtrado.",
    type: "number",
    min: 0,
    max: 10,
    adv: true,
  },
  "bug-report-link": {
    cat: "resource",
    label: "Enlace de bugs",
    desc: "URL mostrada en el menú de pausa del cliente.",
    type: "text",
    adv: true,
  },

  // RCON / API
  "enable-rcon": {
    cat: "admin",
    label: "Activar RCON",
    desc: "Permite ejecutar comandos remotamente por RCON.",
    type: "bool",
  },
  "rcon.port": {
    cat: "admin",
    label: "Puerto RCON",
    desc: "Puerto TCP para consola remota.",
    type: "port",
  },
  "rcon.password": {
    cat: "admin",
    label: "Contraseña RCON",
    desc: "Credencial secreta para autenticar clientes RCON.",
    type: "secret",
  },
  "broadcast-rcon-to-ops": {
    cat: "admin",
    label: "Mostrar RCON a OPs",
    desc: "Notifica a los operadores los comandos de RCON.",
    type: "bool",
    adv: true,
  },
  "broadcast-console-to-ops": {
    cat: "admin",
    label: "Mostrar consola a OPs",
    desc: "Notifica a los operadores los comandos de consola.",
    type: "bool",
    adv: true,
  },
  "enable-query": {
    cat: "admin",
    label: "Activar Query (GS4)",
    desc: "Expone información para monitores externos.",
    type: "bool",
    adv: true,
  },
  "query.port": {
    cat: "admin",
    label: "Puerto Query",
    desc: "Puerto UDP para el protocolo Query.",
    type: "port",
    adv: true,
  },
  "enable-jmx-monitoring": {
    cat: "admin",
    label: "Monitorización JMX",
    desc: "Expone métricas de ticks vía JMX.",
    type: "bool",
    adv: true,
  },
  "management-server-enabled": {
    cat: "admin",
    label: "Activar Management Server",
    desc: "Habilita el servidor de administración integrado.",
    type: "bool",
    adv: true,
  },
  "management-server-host": {
    cat: "admin",
    label: "Host Management Server",
    desc: "Interfaz o dominio de enlace.",
    type: "text",
    adv: true,
  },
  "management-server-port": {
    cat: "admin",
    label: "Puerto Management Server",
    desc: "0 deja el puerto sin asignar / automático.",
    type: "number",
    min: 0,
    max: 65535,
    adv: true,
  },
  "management-server-allowed-origins": {
    cat: "admin",
    label: "Orígenes permitidos (CORS)",
    desc: "Lista de orígenes autorizados.",
    type: "text",
    adv: true,
  },
  "management-server-secret": {
    cat: "admin",
    label: "Secreto Management Server",
    desc: "Token privado generado por el servidor.",
    type: "secret",
    adv: true,
  },
  "management-server-tls-enabled": {
    cat: "admin",
    label: "TLS en Management Server",
    desc: "Cifra el tráfico de administración con TLS.",
    type: "bool",
    adv: true,
  },
  "management-server-tls-keystore": {
    cat: "admin",
    label: "Ruta keystore TLS",
    desc: "Archivo .jks/.p12 para certificados TLS.",
    type: "text",
    adv: true,
  },
  "management-server-tls-keystore-password": {
    cat: "admin",
    label: "Contraseña keystore TLS",
    desc: "Contraseña del certificado keystore.",
    type: "secret",
    adv: true,
  },
};

const PROPERTY_TEXT_EN: Record<
  string,
  { label: string; desc: string; warnText?: string }
> = {
  // General
  motd: {
    label: "Server message (MOTD)",
    desc: "Text shown below the server name in the multiplayer list.",
  },
  gamemode: {
    label: "Game mode",
    desc: "Default mode for new players.",
  },
  difficulty: {
    label: "Difficulty",
    desc: "Global challenge level of the world.",
  },
  hardcore: {
    label: "Hardcore mode",
    desc: "On death, players permanently switch to spectator mode.",
  },
  "force-gamemode": {
    label: "Force game mode on join",
    desc: "Resets players to the default game mode on every login.",
  },
  "level-name": {
    label: "World name",
    desc: "Folder where the main world is stored.",
  },
  "level-seed": {
    label: "World seed",
    desc: "Seed used when generating a new world.",
  },
  "level-type": {
    label: "World type",
    desc: "Terrain generation preset.",
  },
  "generate-structures": {
    label: "Generate structures",
    desc: "Enables villages, strongholds, temples, and modded structures.",
  },
  "generator-settings": {
    label: "Generator settings (JSON)",
    desc: "Custom configuration for flat or special world types.",
  },
  "max-world-size": {
    label: "Max world size",
    desc: "Maximum world border radius in blocks.",
  },
  "spawn-protection": {
    label: "Spawn protection",
    desc: "Block radius around spawn protected from non-OP players.",
  },
  "initial-enabled-packs": {
    label: "Enabled datapacks",
    desc: "Packs enabled when creating the world (comma-separated).",
  },
  "initial-disabled-packs": {
    label: "Disabled datapacks",
    desc: "Packs skipped when creating the world (comma-separated).",
  },

  // Players
  "max-players": {
    label: "Max players",
    desc: "Maximum number of simultaneous players allowed.",
  },
  "online-mode": {
    label: "Online mode (authentication)",
    desc: "Verifies accounts against Mojang/Microsoft.",
    warnText: "Disabling exposes the server to username impersonation.",
  },
  "white-list": {
    label: "Enable whitelist",
    desc: "Only players listed in whitelist.json can join.",
  },
  "enforce-whitelist": {
    label: "Enforce whitelist live",
    desc: "Immediately kicks non-whitelisted players on reload.",
  },
  pvp: {
    label: "PvP combat",
    desc: "Allows players to damage each other.",
  },
  "allow-flight": {
    label: "Allow flight",
    desc: "Recommended with mods to prevent false flying kicks.",
  },
  "enforce-secure-profile": {
    label: "Enforce secure profile",
    desc: "Requires a Mojang-signed public key to join.",
  },
  "hide-online-players": {
    label: "Hide online players on ping",
    desc: "Does not send the online player list in server pings.",
  },
  "prevent-proxy-connections": {
    label: "Prevent proxy connections",
    desc: "Rejects logins when the IP differs from the auth IP.",
  },
  "player-idle-timeout": {
    label: "Idle timeout (min)",
    desc: "0 disables automatic AFK kicking.",
  },
  "pause-when-empty-seconds": {
    label: "Pause when empty (sec)",
    desc: "Pauses ticking after N seconds with no players (0 = off).",
  },
  "op-permission-level": {
    label: "OP permission level",
    desc: "Default privilege level for server operators.",
  },
  "function-permission-level": {
    label: "Function permission level",
    desc: "Execution privileges for datapack functions.",
  },
  "log-ips": {
    label: "Log player IPs",
    desc: "Prints player IP addresses to the console on login.",
  },
  "enable-code-of-conduct": {
    label: "Code of conduct",
    desc: "Prompts players to accept rules on first join.",
  },

  // Network
  "server-ip": {
    label: "Bind IP",
    desc: "Leave empty to listen on all network interfaces.",
  },
  "server-port": {
    label: "Server port",
    desc: "Main TCP/UDP port.",
  },
  "accepts-transfers": {
    label: "Accept transfers",
    desc: "Allows receiving players transferred from another server.",
  },
  "view-distance": {
    label: "View distance (chunks)",
    desc: "Chunks sent to clients in each direction.",
  },
  "simulation-distance": {
    label: "Simulation distance",
    desc: "Active chunks ticking mobs, crops, and redstone.",
  },
  "entity-broadcast-range-percentage": {
    label: "Entity broadcast range (%)",
    desc: "Percentage of base distance for sending entities.",
  },
  "network-compression-threshold": {
    label: "Compression threshold (bytes)",
    desc: "Compresses packets larger than this size (-1 disables).",
  },
  "max-tick-time": {
    label: "Max tick time (ms)",
    desc: "Watchdog stops the server if a tick exceeds this (-1 disables).",
  },
  "max-chained-neighbor-updates": {
    label: "Max chained neighbor updates",
    desc: "Limit of chained block updates per tick.",
  },
  "region-file-compression": {
    label: "Region file compression",
    desc: "Algorithm used when saving chunk files.",
  },
  "sync-chunk-writes": {
    label: "Sync chunk writes",
    desc: "Safer on power loss, but lowers disk performance.",
  },
  "use-native-transport": {
    label: "Use native transport",
    desc: "Optimizes packet handling on supported systems.",
  },
  "rate-limit": {
    label: "Packet rate limit",
    desc: "Packets per second before kicking (0 = unlimited).",
  },
  "enable-status": {
    label: "Respond to status/ping",
    desc: "If disabled, the server appears offline in the list.",
  },
  "status-heartbeat-interval": {
    label: "Status heartbeat interval (sec)",
    desc: "Frequency of updates to status services (0 = off).",
  },

  // Chat / Pack
  "resource-pack": {
    label: "Resource pack URL",
    desc: "Direct .zip link offered to players on join.",
  },
  "resource-pack-id": {
    label: "Pack ID (UUID)",
    desc: "Optional identifier for client caching.",
  },
  "resource-pack-prompt": {
    label: "Resource pack prompt",
    desc: "Custom message shown in the download dialog.",
  },
  "resource-pack-sha1": {
    label: "Pack SHA-1 hash",
    desc: "Verifies integrity and improves local caching.",
  },
  "require-resource-pack": {
    label: "Require resource pack",
    desc: "Disconnects players who decline the download.",
  },
  "chat-spam-threshold-seconds": {
    label: "Chat spam threshold (sec)",
    desc: "Cooldown window for repeated chat messages.",
  },
  "command-spam-threshold-seconds": {
    label: "Command spam threshold (sec)",
    desc: "Rate limit window for player commands.",
  },
  "text-filtering-config": {
    label: "Text filtering config",
    desc: "External chat filtering configuration.",
  },
  "text-filtering-version": {
    label: "Text filtering version",
    desc: "Version of the text filtering schema.",
  },
  "bug-report-link": {
    label: "Bug report link",
    desc: "URL shown in the client pause menu.",
  },

  // RCON / API
  "enable-rcon": {
    label: "Enable RCON",
    desc: "Allows executing commands remotely via RCON.",
  },
  "rcon.port": {
    label: "RCON port",
    desc: "TCP port for the remote console.",
  },
  "rcon.password": {
    label: "RCON password",
    desc: "Secret credential to authenticate RCON clients.",
  },
  "broadcast-rcon-to-ops": {
    label: "Broadcast RCON to OPs",
    desc: "Notifies operators when RCON commands run.",
  },
  "broadcast-console-to-ops": {
    label: "Broadcast console to OPs",
    desc: "Notifies operators when console commands run.",
  },
  "enable-query": {
    label: "Enable Query (GS4)",
    desc: "Exposes server info for external monitors.",
  },
  "query.port": {
    label: "Query port",
    desc: "UDP port for the Query protocol.",
  },
  "enable-jmx-monitoring": {
    label: "JMX monitoring",
    desc: "Exposes tick metrics via JMX.",
  },
  "management-server-enabled": {
    label: "Enable Management Server",
    desc: "Enables the built-in management server.",
  },
  "management-server-host": {
    label: "Management Server host",
    desc: "Bind interface or hostname.",
  },
  "management-server-port": {
    label: "Management Server port",
    desc: "0 leaves the port unassigned / automatic.",
  },
  "management-server-allowed-origins": {
    label: "Allowed origins (CORS)",
    desc: "List of authorized origins.",
  },
  "management-server-secret": {
    label: "Management Server secret",
    desc: "Private token generated by the server.",
  },
  "management-server-tls-enabled": {
    label: "TLS on Management Server",
    desc: "Encrypts management traffic with TLS.",
  },
  "management-server-tls-keystore": {
    label: "TLS keystore path",
    desc: ".jks/.p12 file for TLS certificates.",
  },
  "management-server-tls-keystore-password": {
    label: "TLS keystore password",
    desc: "Password for the keystore certificate.",
  },
};

export function getPropertyMeta(key: string): PropertyMeta {
  const base = PROPERTY_META[key];
  if (!base) {
    return {
      cat: "other",
      label: key,
      desc:
        SYSTEM_LOCALE === "en"
          ? "Extra key or added by a mod."
          : "Clave adicional o añadida por mod.",
      type: "text",
    };
  }
  if (SYSTEM_LOCALE === "en") {
    const en = PROPERTY_TEXT_EN[key];
    if (en) {
      return {
        ...base,
        label: en.label,
        desc: en.desc,
        ...(en.warnText ? { warnText: en.warnText } : {}),
      };
    }
  }
  return base;
}

export function isPortInvalid(key: string, value: string): boolean {
  if (getPropertyMeta(key).type !== "port") return false;
  const trimmed = value.trim();
  if (!/^\d+$/.test(trimmed)) return true;
  const n = Number(trimmed);
  return n < 1 || n > 65535;
}

export function getPropertyValidationError(
  key: string,
  value: string
): string | null {
  const meta = getPropertyMeta(key);
  const isEn = SYSTEM_LOCALE === "en";
  if (meta.type === "port") {
    return isPortInvalid(key, value)
      ? isEn
        ? "Invalid port (1–65535)."
        : "Puerto inválido (1–65535)."
      : null;
  }
  if (meta.type === "number" || meta.type === "range") {
    const trimmed = value.trim();
    if (!trimmed || !/^-?\d+(\.\d+)?$/.test(trimmed)) {
      return isEn ? "Must be a valid number." : "Debe ser un número válido.";
    }
    const n = Number(trimmed);
    if (!Number.isFinite(n)) {
      return isEn ? "Must be a valid number." : "Debe ser un número válido.";
    }
    if (meta.min !== undefined && n < meta.min) {
      return isEn
        ? `Minimum allowed: ${meta.min}.`
        : `Mínimo permitido: ${meta.min}.`;
    }
    if (meta.max !== undefined && n > meta.max) {
      return isEn
        ? `Maximum allowed: ${meta.max}.`
        : `Máximo permitido: ${meta.max}.`;
    }
  }
  return null;
}
