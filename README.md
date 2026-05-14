# Автогара Враца Web App

Responsive React + Firebase прототип за автогара: публично разписание, търсене, запазване на билет, login/register и админ панел за добавяне/редакция/изтриване на курсове.

## Технологии

- React + Vite
- Tailwind CSS
- Firebase Auth
- Firestore
- Firebase Hosting

## Стартиране локално

```bash
npm install
npm run dev
```

Без `.env` приложението работи в demo mode с примерни курсове и localStorage.

Demo admin:

- email: `admin@demo.bg`
- password: `admin123`

## Firebase настройка

1. Създай Firebase проект.
2. Активирай Authentication с Email/Password.
3. Активирай Firestore.
4. Копирай `.env.example` като `.env` и попълни стойностите от Firebase Web App config.
5. Deploy:

```bash
npm run build
firebase deploy
```

Проектът е настроен да се deploy-ва на Firebase Spark plan. `firebase deploy` качва Hosting, Firestore rules и indexes, без Cloud Functions.

## Firestore колекции

Подготвени са правила за:

- `users`
- `stations`
- `bus_companies`
- `routes`
- `trips`
- `tickets`

Админ ролята се пази в `users/{uid}.role`. За първия реален admin потребител създай профил през UI и после промени `role` от `user` на `admin` във Firestore конзолата.

## Следващи стъпки

- Въвеждане на истинското разписание.
- Реални автобусни фирми след проучване.
- Stripe checkout за онлайн плащане.
- PDF билет във Firebase Storage.
- История на билети в потребителски профил.
