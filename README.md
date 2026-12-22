# Props NBA

App para analizar **props de jugadores NBA antes del partido** (puntos, rebotes, asistencias, triples, P+R+A, robos+tapones).
Funciona en **PC** (navegador) y en el **celular** (instalada desde GitHub Pages).

La app viene con **datos de prueba** (verás la etiqueta *DATOS DE PRUEBA*). Para usar datos reales, sigue el paso 1.

---

## 1. Usarla en la PC

Necesitas Python 3 instalado (marca *Add Python to PATH* al instalarlo).

1. **`actualizar_datos.bat`** → descarga las estadísticas reales de NBA.com (tarda 1–2 minutos). Hazlo cada día.
2. **`abrir_app.bat`** → abre la app en tu navegador. No cierres la ventana negra mientras la usas.

> No abras `index.html` con doble clic: el navegador bloquea la lectura de los datos. Usa siempre `abrir_app.bat`.

## 2. Usarla en el celular (GitHub Pages)

1. Crea un repositorio en GitHub (por ejemplo `props-nba`) y sube **todos** los archivos de esta carpeta (incluida la carpeta oculta `.github`).
2. En el repositorio: **Settings → Pages → Branch: `main` / `(root)` → Save**.
3. En 1–2 minutos tendrás la app en `https://TU-USUARIO.github.io/props-nba/`.
4. Ábrela en Chrome del celular → menú ⋮ → **Agregar a pantalla principal**. Queda como app.

### Datos automáticos
El archivo `.github/workflows/actualizar-datos.yml` actualiza los datos solo, **2 veces al día**.
Para probarlo ya: pestaña **Actions → Actualizar datos NBA → Run workflow**.

**Plan B:** si NBA.com llegara a bloquear a los servidores de GitHub, Si en *Actions* sale error (rojo), actualiza desde tu PC con
`actualizar_datos.bat` y contesta **S** cuando pregunte si subir a GitHub (necesitas Git instalado y el repositorio clonado).

---

## Cómo se usa

1. **Elige el partido** (los de hoy salen solos; con *Otro partido…* eliges los equipos a mano).
2. **Elige jugador y apuesta**, y escribe la **línea** de tu casa de apuestas.
   Los **momios son opcionales** (decimal `1.87` o americano `-115`); con ellos la app dice si el pago conviene.
3. **Resultado**: semáforo *Buena / Dudosa / Evítala*, cuántas de 10 veces acierta, los puntos esperados y el momio mínimo.

Debajo explica **por qué**, cómo es el **rival** (defensivo u ofensivo) y sus **últimos 5/10/15/20 partidos**,
que puedes filtrar en **Todos**, **vs el rival (H2H)** o **vs otros equipos**.

## Cómo calcula

- **Base:** su producción por minuto (los partidos recientes pesan más) × los minutos que viene jugando.
- **Rival:** cuánto permite ese equipo a jugadores de su posición (bases, aleros o pivots) comparado con el promedio de la liga.
- **H2H:** cómo le ha ido contra ese rival esta temporada y la pasada (pesa más cuantos más partidos haya).
- **Local / visitante:** si suele producir más en casa o fuera.
- **Probabilidad:** combina la proyección con la variación del jugador y su historial real contra esa línea.

En pruebas con datos simulados el modelo quedó bien calibrado (cuando dice 60 %, acertó cerca del 60 %);
con datos reales hay que comprobarlo con el tiempo. Ningún modelo acierta 80–100 % de forma constante; con momio -110 se necesita **52.4 %** para no perder dinero.

## Archivos

| Archivo | Qué es |
|---|---|
| `index.html`, `style.css`, `core.js`, `js/*.js` | La app (`core.js` = cálculos; `js/` = una parte por pestaña) |
| `data/nba.json` | Las estadísticas (las genera el script) |
| `scripts/game_model.py` | Modelo del partido (ritmo, ataque, defensa, local) y su prueba histórica |
| `scripts/update_data.py` | Descarga los box scores del CDN público de NBA.com (`--demo` = datos de prueba) |
| `data/cache/` | Box scores ya descargados (para no bajarlos otra vez) |
| `abrir_app.bat`, `actualizar_datos.bat` | Atajos para Windows |
| `manifest.webmanifest`, `sw.js`, `icons/` | Para instalarla en el celular y que funcione sin internet |
