package br.com.ima.campo;

import android.content.ContentProvider;
import android.content.ContentValues;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;

import java.io.File;
import java.io.FileNotFoundException;
import java.io.IOException;

public class PhotoProvider extends ContentProvider {
    public static final String AUTHORITY = "br.com.ima.campo.photos";

    public static Uri getUriForFile(String fileName) {
        return new Uri.Builder()
                .scheme("content")
                .authority(AUTHORITY)
                .appendPath(fileName)
                .build();
    }

    @Override
    public boolean onCreate() {
        return true;
    }

    private File resolveSafeFile(Uri uri) throws FileNotFoundException {
        if (getContext() == null) {
            throw new FileNotFoundException("Contexto indisponível");
        }
        String last = uri.getLastPathSegment();
        if (last == null || last.contains("..") || last.contains("/") || last.contains("\\")) {
            throw new FileNotFoundException("Caminho de arquivo inválido");
        }
        File dir = new File(getContext().getCacheDir(), "photos");
        if (!dir.exists() && !dir.mkdirs()) {
            throw new FileNotFoundException("Não foi possível criar diretório temporário de fotos");
        }
        try {
            File target = new File(dir, last).getCanonicalFile();
            File base = dir.getCanonicalFile();
            if (!target.getPath().startsWith(base.getPath() + File.separator)) {
                throw new FileNotFoundException("Acesso fora do diretório autorizado");
            }
            return target;
        } catch (IOException e) {
            throw new FileNotFoundException("Erro ao resolver arquivo: " + e.getMessage());
        }
    }

    @Override
    public ParcelFileDescriptor openFile(Uri uri, String mode) throws FileNotFoundException {
        File file = resolveSafeFile(uri);
        int flags = 0;
        if (mode != null && mode.contains("w")) {
            flags = ParcelFileDescriptor.MODE_CREATE
                    | ParcelFileDescriptor.MODE_READ_WRITE
                    | ParcelFileDescriptor.MODE_TRUNCATE;
        } else {
            flags = ParcelFileDescriptor.MODE_READ_ONLY;
        }
        return ParcelFileDescriptor.open(file, flags);
    }

    @Override
    public String getType(Uri uri) {
        return "image/jpeg";
    }

    @Override
    public Cursor query(Uri uri, String[] projection, String selection, String[] selectionArgs, String sortOrder) {
        return null;
    }

    @Override
    public Uri insert(Uri uri, ContentValues values) {
        return null;
    }

    @Override
    public int delete(Uri uri, String selection, String[] selectionArgs) {
        try {
            File file = resolveSafeFile(uri);
            return file.exists() && file.delete() ? 1 : 0;
        } catch (FileNotFoundException e) {
            return 0;
        }
    }

    @Override
    public int update(Uri uri, ContentValues values, String selection, String[] selectionArgs) {
        return 0;
    }
}
