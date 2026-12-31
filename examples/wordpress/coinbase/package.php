<?php
// Build an uploadable WordPress folder from two reviewed files only.
if ( PHP_SAPI !== 'cli' || defined( 'ABSPATH' ) ) {
    exit;
}
if ( ! class_exists( 'ZipArchive' ) || $argc !== 2 || ! str_ends_with( $argv[1], '.zip' ) ) {
    fwrite( STDERR, "Use PHP with the zip extension and run php package.php output.zip\n" );
    exit( 1 );
}

require __DIR__ . '/test.php';

$files = [
    'bitpont-base-help/bitpont-base-help.php' => __DIR__ . '/bitpont-base-help.php',
    'bitpont-base-help/LICENSE'               => dirname( __DIR__, 3 ) . '/LICENSE',
];
$contents = [];
foreach ( $files as $name => $source ) {
    $data = file_get_contents( $source );
    if ( false === $data || '' === $data ) {
        throw new RuntimeException( "Missing or empty file $name" );
    }
    $contents[ $name ] = $data;
}

$archive = new ZipArchive();
if ( true !== $archive->open( $argv[1], ZipArchive::CREATE | ZipArchive::EXCL ) ) {
    throw new RuntimeException( 'Use a new ZIP path in a writable directory.' );
}
foreach ( $contents as $name => $data ) {
    if ( ! $archive->addFromString( $name, $data )
        || ! $archive->setExternalAttributesName( $name, ZipArchive::OPSYS_UNIX, 0100644 << 16 )
        || ! $archive->setCompressionName( $name, ZipArchive::CM_STORE )
        || ! $archive->setMtimeName( $name, 946684800 ) ) {
        throw new RuntimeException( "Could not package $name" );
    }
}
if ( ! $archive->close() || true !== $archive->open( $argv[1], ZipArchive::RDONLY | ZipArchive::CHECKCONS )
    || $archive->numFiles !== count( $contents ) ) {
    throw new RuntimeException( 'Could not verify the package.' );
}
foreach ( $contents as $name => $data ) {
    if ( $archive->getFromName( $name ) !== $data ) {
        throw new RuntimeException( "Package mismatch for $name" );
    }
}
$archive->close();
echo hash_file( 'sha256', $argv[1] ) . '  ' . $argv[1] . "\n";
