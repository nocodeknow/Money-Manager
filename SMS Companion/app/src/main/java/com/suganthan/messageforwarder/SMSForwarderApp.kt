package com.suganthan.messageforwarder

import android.app.Application
import android.util.Log
import com.suganthan.messageforwarder.data.MessageRepository

class SMSForwarderApp : Application() {
    override fun onCreate() {
        super.onCreate()
        Log.i("SMSForwarderApp", "Application starting. Initializing MessageRepository.")
        MessageRepository.getInstance(this)
    }
}
