# Changelog

Todos los cambios notables de este proyecto se documentarán en este archivo.

El formato está basado en [Keep a Changelog](https://keepachangelog.com/es-ES/1.1.0/),
y este proyecto sigue [Versionado Semántico](https://semver.org/lang/es/).

## [Unreleased]

### Cambiado
- Raíz del repositorio Git movida a `client/` para incluir el workspace de Cargo (`core/` y `desktop/src-tauri/`).
- Añadido `.gitignore` en `client/` y eliminados `node_modules/` y `dist/` del seguimiento de Git.

### Añadido
- Archivo `LICENSE` añadido a la raíz del repositorio (`client/`).
- Workflow de GitHub Actions (`.github/workflows/release.yml`) para compilar y crear borradores de release en Windows al publicar un tag `v*` o ejecutarlo manualmente.

## [0.2.0] - 2026-12-30

### Añadido
- **Asistente de creación de servidor desde cero**: detección automática cuando la carpeta `server/` hermana de `client/` no existe o está vacía, con flujo paso a paso (tipo/versión → ajustes básicos, RAM e importación opcional de mods → aceptación del EULA → descarga/instalación con consola en vivo → pantalla final).
- **Soporte de loaders**: descarga e inicialización oficial de **NeoForge** (ejecutando `--installServer`), **Fabric**, **Paper** (API **Fill v3** en `fill.papermc.io/v3`) y **Vanilla**, junto con detección de Java del sistema.
- **Importación de perfiles de mods en la creación**: para cualquier loader distinto a **Vanilla**, opción en el paso de ajustes y en la pantalla final para abrir el importador de **Modrinth / CurseForge**.

### Cambiado
- **Detección y arranque de servidor**: `mcserver-core` ahora reconoce y arranca tanto archivos `@win_args.txt`/`@unix_args.txt` (NeoForge/Forge) como ejecutables `-jar` (`fabric-server-launch.jar`, `paper-*.jar`, `server.jar`).
- **Estilos del asistente**: `color-scheme` y desplegables `<select>` adaptados a los temas **Dark / Warm Paper**, scroll vertical corregido en ventanas pequeñas y campos numéricos sin flechas ni sugerencias de autorrelleno.

### Corregido
- **Bloqueo al finalizar NeoForge**: añadido el control de ramas (`if ...is_some()`) en `tokio::select!` al leer `stdout`/`stderr` del instalador para cerrar correctamente el proceso de instalación y generar los archivos base.

## [0.1.0] - 2026-12-29

### Añadido
- **Aplicación de escritorio** con Tauri 2, Rust y React para gestionar un servidor local de Minecraft (NeoForge / modded) desde una interfaz única.
- **Control del servidor**: acciones para iniciar, detener, reiniciar y **Force Kill**, con cierre ordenado al salir de la aplicación o pulsar `Ctrl+C`.
- **Consola en vivo**: filtros (`All`, `Warn`, `Error`, `Chat`), auto-scroll inteligente e historial persistente navegable con las flechas `↑`/`↓`.
- **Métricas y red**: uso de RAM del proceso JVM, uptime, IP local, IP pública y puerto con copia rápida.
- **Gestión de jugadores**: listado de jugadores conectados y baneados con acciones de `OP`/`DEOP`, `Whitelist`, `Kick`, `Ban`/`Unban` y cambio de `Gamemode`.
- **Configuración**:
  - Editor de `server.properties` por categorías, validación numérica y vista `Form` / `Raw`.
  - Editor de `game_rules.dat` (NBT offline y `/gamerule` en vivo con el servidor online).
  - Editor de `user_jvm_args.txt` con selector de RAM (`-Xms` / `-Xmx`) y presets (Aikar's G1GC, ZGC Generacional, Mínimo).
- **Mods**: sincronización de metadatos e iconos con Modrinth por SHA-1, activación/desactivación (`.jar` ↔ `.jar.disabled`) y editor de archivos de configuración (`TOML`, `JSON`, `properties`).
- **Backups**: copias manuales y automáticas (por intervalo, al detener o antes de reiniciar), fijado (*pin*), rotación por cantidad/tamaño y restauración segura con copia previa y rollback.
- **Interfaz**: idioma automático según el sistema (ES/EN) y tema **Dark / Warm Paper**.
- **Detección del servidor**: resolución automática mediante la variable de entorno `MCSERVER_DIR` o una carpeta `server/` con `server.properties`.
