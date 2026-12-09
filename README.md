# DoKa_BaloncestoESPE

## Desarrollo local

Requiere Node.js 22.13 o posterior.

1. Instala las dependencias con `npm.cmd install`.
2. Copia `.env.example` como `.env` y completa los datos SMTP del proveedor de correo. No compartas ni subas `.env`.
3. Inicia el sitio con `npm.cmd start`.
4. Abre `http://localhost:3000`.

El correo administrativo predeterminado es `dmvega7@espe.edu.ec`. El servidor guarda cuentas, sesiones, solicitudes de recuperación y correos pendientes en `data/auth.sqlite`. Si SMTP no está configurado en desarrollo, los correos quedan en cola y la interfaz avisa que no se enviaron.

El registro notifica al usuario y al administrador. La recuperación usa tokens aleatorios de un solo uso, almacenados como hash y válidos durante 30 minutos. Las contraseñas se protegen con `scrypt`; nunca se incluyen en correos.

## Publicación en Render

El proyecto incluye `render.yaml` para publicar el servidor en Render y conectar `doka-baloncesto.ec`. Render administra el certificado HTTPS y redirige el tráfico HTTP a HTTPS. La configuración conserva SQLite en un disco persistente; el servicio y el disco tienen costo según el plan vigente. No cambies el servicio a un plan gratuito: ese plan no admite el disco y se perderían las cuentas al reiniciarse.

1. Crea un repositorio **privado** en GitHub y sube el proyecto. No subas `.env`, contraseñas SMTP ni la carpeta `data/`; están excluidas en `.gitignore`.
2. Crea una cuenta en Render y crea un Blueprint desde ese repositorio. Render detectará `render.yaml`.
3. Configura `SMTP_HOST`, `SMTP_USER` y `SMTP_PASSWORD` como variables secretas en Render antes de iniciar el servicio. Sin esas variables, el servidor no inicia en producción. No las agregues a `render.yaml` ni las compartas por el chat.
4. En Render, verifica el dominio y configura en el proveedor donde compraste `doka-baloncesto.ec` los registros DNS exactos que Render muestre. Espera la verificación del dominio y del certificado TLS.
5. Cuando la implementación y el DNS estén listos, abre `https://doka-baloncesto.ec`.

El servicio usa `APP_BASE_URL=https://doka-baloncesto.ec`, `ADMIN_EMAIL=dmvega7@espe.edu.ec` y guarda la base de datos en `/var/data/auth.sqlite`. Nunca publiques el repositorio como público si contiene información privada.
