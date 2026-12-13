package com.pocketpal.antichat

import androidx.core.content.FileProvider

/** Its own class, so it never clashes with a library's FileProvider entry. */
class UpdateFileProvider : FileProvider()
