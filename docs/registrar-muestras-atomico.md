# Publicación segura de Registrar muestras

1. Mantener el piloto en borrador hasta autorizar la publicación.
2. Probar en una base aislada con datos ficticios y las migraciones de TALCSYS; aplicar la nueva función de Postgres antes de publicar web o Android. No exige convertir ni reconstruir registros.
3. El APK y la web usan una sola operación para actualizar resultados, estado y auditoría. El reintento reutiliza el ID. Si cambia la revisión de la ficha o de una prueba, no hay escrituras de ese intento.
4. Un borrador está cifrado en IndexedDB, asociado a la sesión y al navegador, y no se reenvía solo. No representa una confirmación de la nube. Si el usuario decide descartarlo, la confirmación local no revierte cambios ya aplicados.
5. Comprobación local independiente de servicios externos: en un entorno de desarrollo, instalar opcionalmente `npm install --no-save --no-package-lock @electric-sql/pglite` y ejecutar `node scripts/verify-home-visit-samples-postgres.mjs`. Esta prueba usa un esquema ficticio; antes de producción, verificar además la cadena de migraciones y los roles efectivos en un proyecto aislado. El paquete no forma parte del APK.
