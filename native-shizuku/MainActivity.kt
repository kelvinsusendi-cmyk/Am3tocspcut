package id.amkecapcut.studio

import android.os.Bundle
import com.getcapacitor.BridgeActivity

class MainActivity : BridgeActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        registerPlugin(ShizukuCapCutPlugin::class.java)
        super.onCreate(savedInstanceState)
    }
}
