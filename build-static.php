<?php
declare(strict_types=1);

if (PHP_SAPI !== 'cli') {
    http_response_code(404);
    exit;
}

$destination = $argv[1] ?? __DIR__ . '/dist';
if (!is_dir($destination) && !mkdir($destination, 0777, true)) {
    throw new RuntimeException('No se pudo crear la carpeta de salida.');
}
$staticTarget = realpath($destination);
if ($staticTarget === false || scandir($staticTarget) !== ['.', '..']) {
    throw new RuntimeException('Usa una carpeta de salida vacía.');
}

foreach (['game.js', 'style.css', 'register-cache.js'] as $name) {
    if (!copy(__DIR__ . '/' . $name, $staticTarget . '/' . $name)) {
        throw new RuntimeException('No se pudo copiar ' . $name);
    }
}
foreach (['src', 'src-css', 'media'] as $directory) {
    $root = __DIR__ . '/' . $directory;
    $files = new RecursiveIteratorIterator(new RecursiveDirectoryIterator($root, FilesystemIterator::SKIP_DOTS));
    foreach ($files as $file) {
        if ($file->isLink() || !$file->isFile() ||
            !in_array(strtolower($file->getExtension()), ['js', 'mjs', 'css', 'mp3', 'png', 'ico', 'ttf'], true)) {
            continue;
        }
        $relative = substr($file->getPathname(), strlen(__DIR__) + 1);
        $output = $staticTarget . '/' . $relative;
        $parent = dirname($output);
        if ((!is_dir($parent) && !mkdir($parent, 0777, true)) || !copy($file->getPathname(), $output)) {
            throw new RuntimeException('No se pudo copiar ' . $relative);
        }
    }
}

foreach (['index.html' => 'index.php', 'cache-worker.js' => 'cache-worker.php'] as $output => $template) {
    ob_start();
    require __DIR__ . '/' . $template;
    if (file_put_contents($staticTarget . '/' . $output, ob_get_clean()) === false) {
        throw new RuntimeException('No se pudo generar ' . $output);
    }
}
echo 'Sitio estático generado en ' . $staticTarget . PHP_EOL;
