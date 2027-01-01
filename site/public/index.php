<?php
declare(strict_types=1);

use PHPMailer\PHPMailer\PHPMailer;

require __DIR__ . '/../vendor/autoload.php';

const MAX_MAILS_PER_HOUR = 20;

session_start([
    'cookie_httponly' => true,
    'cookie_samesite' => 'Lax',
    'cookie_secure' => ($_SERVER['HTTP_X_FORWARDED_PROTO'] ?? '') === 'https',
]);
$_SESSION['token'] ??= bin2hex(random_bytes(32));

function e(string $value): string
{
    return htmlspecialchars($value, ENT_QUOTES | ENT_SUBSTITUTE, 'UTF-8');
}

function field(string $name): string
{
    $value = $_POST[$name] ?? '';
    return is_string($value) ? trim($value) : '';
}

// Limite globale : évite qu'un robot remplisse la boîte mail.
function underHourlyLimit(): bool
{
    $file = fopen(sys_get_temp_dir() . '/contact-rate.json', 'c+');
    flock($file, LOCK_EX);
    $sent = json_decode(stream_get_contents($file) ?: '[]', true) ?: [];
    $sent = array_values(array_filter($sent, fn ($t) => $t > time() - 3600));
    $allowed = count($sent) < MAX_MAILS_PER_HOUR;
    if ($allowed) {
        $sent[] = time();
    }
    ftruncate($file, 0);
    rewind($file);
    fwrite($file, json_encode($sent));
    fclose($file);
    return $allowed;
}

function sendMail(string $name, string $email, string $message): void
{
    $mail = new PHPMailer(true);
    $mail->isSMTP();
    $mail->CharSet = 'UTF-8';
    $mail->Host = (string) getenv('SMTP_HOST');
    $mail->Port = (int) (getenv('SMTP_PORT') ?: 587);
    $mail->Timeout = 15;
    if (getenv('SMTP_USER')) {
        $mail->SMTPAuth = true;
        $mail->Username = (string) getenv('SMTP_USER');
        $mail->Password = (string) getenv('SMTP_PASSWORD');
        $mail->SMTPSecure = $mail->Port === 465
            ? PHPMailer::ENCRYPTION_SMTPS
            : PHPMailer::ENCRYPTION_STARTTLS;
    }
    $mail->setFrom((string) getenv('MAIL_FROM'), 'Formulaire de contact');
    $mail->addAddress((string) getenv('MAIL_TO'));
    $mail->addReplyTo($email, $name);
    $mail->Subject = 'Nouveau message de ' . $name;
    $mail->Body = "Nom : $name\nE-mail : $email\n\n$message\n";
    $mail->send();
}

$errors = [];
$name = $email = $message = '';

if ($_SERVER['REQUEST_METHOD'] === 'POST') {
    $name = field('name');
    $email = field('email');
    $message = field('message');

    if (!hash_equals($_SESSION['token'], field('token'))) {
        $errors[] = 'La page a expiré, renvoie le formulaire.';
    }
    if ($name === '' || mb_strlen($name) > 100 || preg_match('/[\r\n]/', $name)) {
        $errors[] = 'Indique ton nom (100 caractères maximum).';
    }
    if (mb_strlen($email) > 200 || !filter_var($email, FILTER_VALIDATE_EMAIL)) {
        $errors[] = 'Indique une adresse e-mail valide.';
    }
    if ($message === '' || mb_strlen($message) > 5000) {
        $errors[] = 'Écris un message (5000 caractères maximum).';
    }

    if (!$errors) {
        // Champ piège : invisible pour un humain, souvent rempli par les robots.
        $isBot = field('website') !== '';
        try {
            if (!$isBot) {
                if (!underHourlyLimit()) {
                    throw new RuntimeException('Limite horaire atteinte');
                }
                sendMail($name, $email, $message);
            }
            $_SESSION['sent'] = true;
            header('Location: /', true, 303);
            exit;
        } catch (Exception $ex) {
            error_log('Contact : ' . $ex->getMessage());
            $errors[] = "Le message n'a pas pu être envoyé. Réessaie plus tard.";
        }
    }
}

$sent = !empty($_SESSION['sent']);
unset($_SESSION['sent']);
?>
<!doctype html>
<html lang="fr">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Contact</title>
  <link rel="stylesheet" href="style.css">
</head>
<body>
  <main>
    <h1>Contacte-moi</h1>

    <?php if ($sent): ?>
      <p class="notice ok" role="status">Merci, ton message a bien été envoyé.</p>
    <?php endif; ?>

    <?php if ($errors): ?>
      <ul class="notice error" role="alert">
        <?php foreach ($errors as $error): ?>
          <li><?= e($error) ?></li>
        <?php endforeach; ?>
      </ul>
    <?php endif; ?>

    <form method="post" action="/">
      <input type="hidden" name="token" value="<?= e($_SESSION['token']) ?>">

      <label for="name">Nom</label>
      <input id="name" name="name" required maxlength="100" autocomplete="name" value="<?= e($name) ?>">

      <label for="email">E-mail</label>
      <input id="email" name="email" type="email" required maxlength="200" autocomplete="email" value="<?= e($email) ?>">

      <label for="message">Message</label>
      <textarea id="message" name="message" rows="6" required maxlength="5000"><?= e($message) ?></textarea>

      <div class="trap" aria-hidden="true">
        <label for="website">Ne pas remplir</label>
        <input id="website" name="website" tabindex="-1" autocomplete="off">
      </div>

      <button type="submit">Envoyer</button>
    </form>

    <p class="legal">Les informations saisies servent uniquement à répondre à ton message.</p>
  </main>
</body>
</html>
