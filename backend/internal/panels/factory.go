package panels

import (
	"encoding/json"
	"fmt"

	"github.com/yuzservice/mixpanels/backend/internal/models"
)

func NewProvider(panelType, baseURL string, creds models.PanelCredentials, rawOptions json.RawMessage, allowPrivate bool) (PanelProvider, error) {
	if err := ValidatePanelURL(baseURL, allowPrivate); err != nil {
		return nil, err
	}

	insecureTLS := false
	if len(rawOptions) > 0 {
		var opts map[string]any
		if err := json.Unmarshal(rawOptions, &opts); err == nil {
			if v, ok := opts["insecure_tls"].(bool); ok {
				insecureTLS = v
			}
		}
	}

	switch panelType {
	case "3x-ui":
		return NewXUIAdapter(baseURL, creds.Username, creds.Password, creds.Token, insecureTLS), nil
	case "marzban":
		return NewMarzbanAdapter(baseURL, creds.Username, creds.Password, creds.Token, insecureTLS), nil
	case "pasarguard":
		return NewPasarGuardAdapter(baseURL, creds.Username, creds.Password, creds.Token, insecureTLS), nil
	case "nodex":
		return NewNodexAdapter(baseURL, creds.Username, creds.Password, creds.Token, insecureTLS), nil
	default:
		return nil, fmt.Errorf("unsupported panel type: %s", panelType)
	}
}
