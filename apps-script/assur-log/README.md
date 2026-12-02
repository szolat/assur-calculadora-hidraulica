# ASSUR Log — Apps Script de la Calculadora Hidráulica

El código vive **fuera del repo**, en Google Drive. Esta carpeta guarda la versión corregida como referencia.

| Dato | Valor |
|---|---|
| Proyecto en Drive | "Proyecto sin título" (id `1hvkRoI4-pfopNEpJ4Wsq6nieSnaF7e0zM8PkX2MKKcgPVPS1cGYwHYww`) |
| Web App que usa `index.html` | `https://script.google.com/macros/s/AKfycbzy7I-zlqZs2nkNGvormIacpM7O0V8ni255ylOyk84LGGQsQ4PqokReMsHBJ18U9BD-/exec` |
| Hoja de log | `10iF60hv6dgfsZKGxIRPvl1iQ1NOZEjPpuPuNzBpkZxE` (pestañas eventos / reportes / email_log) |
| CRM (solo se agregan filas) | `1uslDHH4UvATJ10089sK6mubSYvQnQnmhngMmmaMT7vw` › Leads y Actividades |

## Qué cambia (2026-12-02)
1. **"FALLO EMAIL"**: el manifiesto no declaraba `oauthScopes`, así que el permiso de envío nunca se autorizó al implementar. Ahora hay scopes explícitos y una función `autorizar()`. En `email_log` se guarda el motivo real del error.
2. **Aviso** a `szola@assur.mx` y `zolasergiot@gmail.com`, con `replyTo` = correo del lead.
3. **CRM**: cada reporte PDF real (no de prueba) se agrega a **Leads** con el siguiente ID `L-####`, Origen "Calculadora Hidráulica", Etapa "Nuevo", Prioridad "Alta" y la próxima acción para mañana. También se agrega a **Actividades** como "Alta en CRM". Usa `LockService` y solo `appendRow`.
4. **Seguridad**: el token de WhatsApp Cloud API estaba escrito en el código. Ahora se lee de *Propiedades del script › `WA_TOKEN`*. **Rota el token** en Meta, porque el anterior quedó expuesto en el archivo de Drive.

## Cómo implementar (sin cambiar la URL)
1. Abre el proyecto en script.google.com.
2. *Configuración del proyecto*: activa "Mostrar appsscript.json" y pega `appsscript.json`.
3. En *Propiedades del script*, agrega `WA_TOKEN` con el token nuevo (rotado).
4. Reemplaza `Código.gs` con `Codigo.gs`.
5. Ejecuta `autorizar` una vez, acepta los permisos y confirma que llegue el correo de prueba.
6. Ve a *Implementar › Administrar implementaciones*, edita la implementación existente y elige **Versión: nueva**. Así se conserva la URL `/exec`.
7. Genera un PDF de prueba con el nombre "TEST". Debe llegar el correo y **no** se crea el lead. Después genera uno real y revisa Leads.
