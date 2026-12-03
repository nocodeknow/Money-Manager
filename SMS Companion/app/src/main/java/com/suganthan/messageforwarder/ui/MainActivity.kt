package com.suganthan.messageforwarder.ui

import android.Manifest
import android.content.pm.PackageManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.enableEdgeToEdge
import androidx.activity.result.contract.ActivityResultContracts
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.core.content.ContextCompat
import com.suganthan.messageforwarder.data.MessageRepository
import com.suganthan.messageforwarder.ui.theme.MessageForwarderTheme

class MainActivity : ComponentActivity() {

    private lateinit var repository: MessageRepository
    private var hasSmsPermission by mutableStateOf(false)

    private val smsPermissionsLauncher = registerForActivityResult(
        ActivityResultContracts.RequestMultiplePermissions()
    ) { permissions ->
        val receiveGranted = permissions[Manifest.permission.RECEIVE_SMS] == true
        val readGranted = permissions[Manifest.permission.READ_SMS] == true
        if (receiveGranted && readGranted) {
            Toast.makeText(this, "SMS Receiver & Catch-Up access enabled", Toast.LENGTH_SHORT).show()
        }
        refreshPermissions()
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        enableEdgeToEdge()
        super.onCreate(savedInstanceState)
        repository = MessageRepository.getInstance(this)
        refreshPermissions()

        setContent {
            MessageForwarderTheme {
                MessageForwarderApp(
                    repository = repository,
                    hasSmsPermission = hasSmsPermission,
                    onRequestSmsPermission = { requestSmsPermissions() }
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        refreshPermissions()
    }

    override fun onPause() {
        super.onPause()
        if (::repository.isInitialized) {
            repository.updateSessionTimestamp()
        }
    }

    private fun refreshPermissions() {
        val receiveGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECEIVE_SMS
        ) == PackageManager.PERMISSION_GRANTED
        val readGranted = ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.READ_SMS
        ) == PackageManager.PERMISSION_GRANTED
        hasSmsPermission = receiveGranted && readGranted
    }

    private fun requestSmsPermissions() {
        val permissions = mutableListOf(
            Manifest.permission.RECEIVE_SMS,
            Manifest.permission.READ_SMS
        )
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            permissions.add(Manifest.permission.POST_NOTIFICATIONS)
        }
        smsPermissionsLauncher.launch(permissions.toTypedArray())
    }
}
