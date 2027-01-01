package com.esredson.rockeditor;

import org.json.JSONException;
import org.json.JSONObject;

import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.Charset;
import java.nio.charset.StandardCharsets;

/** Turns the bytes of a text file into text and back, in the encoding the file already has. */
final class TextCodec {
    private static final String UTF8_BOM = "UTF-8-BOM";

    private TextCodec() {
    }

    /** Puts "text" and "charset" in the reply, or returns false when the bytes are not text. */
    static boolean decode(byte[] bytes, JSONObject reply) throws JSONException {
        String text;
        String charset = "UTF-8";
        if (startsWith(bytes, 0xEF, 0xBB, 0xBF)) {
            charset = UTF8_BOM;
            text = new String(bytes, 3, bytes.length - 3, StandardCharsets.UTF_8);
        } else if (startsWith(bytes, 0xFF, 0xFE) || startsWith(bytes, 0xFE, 0xFF)) {
            charset = "UTF-16";
            text = new String(bytes, StandardCharsets.UTF_16);
        } else {
            for (byte b : bytes) if (b == 0) return false;
            try {
                text = StandardCharsets.UTF_8.newDecoder().decode(ByteBuffer.wrap(bytes)).toString();
            } catch (CharacterCodingException older) {
                charset = "windows-1252"; // how older Windows programs save text
                text = new String(bytes, Charset.forName(charset));
            }
        }
        reply.put("text", text);
        reply.put("charset", charset);
        return true;
    }

    /** The encoding to write with: a character the old encoding doesn't have turns the file into UTF-8. */
    static String charsetFor(String text, String charset) {
        if (charset.equals(UTF8_BOM) || Charset.forName(charset).newEncoder().canEncode(text)) return charset;
        return "UTF-8";
    }

    static byte[] encode(String text, String charset) {
        if (charset.equals(UTF8_BOM)) return ("\uFEFF" + text).getBytes(StandardCharsets.UTF_8);
        return text.getBytes(Charset.forName(charset));
    }

    private static boolean startsWith(byte[] bytes, int... start) {
        if (bytes.length < start.length) return false;
        for (int i = 0; i < start.length; i++) if ((bytes[i] & 0xFF) != start[i]) return false;
        return true;
    }
}
